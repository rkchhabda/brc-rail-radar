"""BRC Rail Radar import pipeline (Milestones 1B/1C).

Repeatable: every run replaces derived rows for the same source hashes inside
one transaction, so rerunning never duplicates records.  Manual corrections
live in the `correction` table, survive reimports and are applied when the
snapshot is built.  `--snapshot-only` rebuilds the served snapshot from the
database without reopening the PDFs.

Source labels used throughout:
  WTT provisional          timing read from WTT No. 99 grid, unreviewed
  WTT provisional+TR cal   WTT timing, running days/day offset from TrainRadar
  TrainRadar fallback      public archive-derived timing, no WTT match
"""
import argparse
import collections
import datetime as dt
import functools
import gzip
import hashlib
import heapq
import json
import math
import os
import re
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

from paths import DATA, SOURCE
from wtt_extract import Matcher, extract_pages, parse_days, category_of
from reference_index import PATTERNS

REF_DEFAULT = Path(os.environ["LOCALAPPDATA"]) / "BRC-Rail-Radar-ref" / "trainradar"
UPSTREAM_SHA = "738838a53ce0d51097eedadad920371e9ac9e96f"
DB_PATH = Path(os.environ.get("BRC_DB", DATA / "brc.sqlite"))
BBOX = (71.6, 20.8, 74.9, 23.75)  # display extent lon/lat

SCHEMA = """
create table if not exists source_document(sha256 text primary key, part int, filename text, pages int, edition text, imported_at text);
create table if not exists page(id text primary key, sha256 text, part int, pdf_page int, printed_page text, text text, words_json text);
create table if not exists upstream(name text primary key, revision text, path text, imported_at text);
create table if not exists station(code text primary key, name text, lon real, lat real, zone text, division text, coord_source text, wtt_rows int, status text);
create table if not exists wtt_table(id text primary key, label_page text, pages text, direction text, section text, rows int);
create table if not exists wtt_row(table_id text, row int, label_raw text, code text, method text, confidence real, km text, km_inter text, row_kind text, primary key(table_id,row));
create table if not exists wtt_column(id text primary key, table_id text, page text, col int, train_no text, direction text, title_raw text, category text,
    days_raw text, days_mask int, days_kind text, from_page text, to_page text, speed text, load text, composition text, traction text, header_box text);
create table if not exists wtt_cell(id text primary key, column_id text, table_id text, row int, kind text, raw_seconds int, box text, status text);
create table if not exists allowance(id text primary key, column_id text, train_no text, kind text, raw_seconds int, label_raw text, status text);
create table if not exists reference(page text, category text, line int, raw_text text, primary key(page,category,line));
create table if not exists correction(target text primary key, field text, value text, note text, created_at text);
create table if not exists visit(id text primary key, column_id text, train_no text, seq int, row int, station text, arr int, dep int, kind text,
    day_offset int, km text, direction text, status text, evidence text);
create table if not exists leg(id integer primary key, train_no text, variant text, a text, b text, start int, end int, dwell int, mask int,
    calendar text, source text, path_key text, corridor text, bridged int, evidence text);
create table if not exists section(key text primary key, a text, b text, km real, hops int, geometry text, source text);
create table if not exists gap(kind text, train_no text, a text, b text, ref text, detail text);
create table if not exists import_run(id integer primary key, started text, finished text, mode text, summary text);
create table if not exists snapshot(id integer primary key, built_at text, payload text);
"""


def now():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))).isoformat(timespec="seconds")


def sha_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def load_upstream(root):
    rev = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    if rev != UPSTREAM_SHA:
        raise SystemExit(f"Unexpected TrainRadar revision {rev}")
    def load(name):
        with gzip.open(root / "public/data" / name, "rt", encoding="utf8") as f:
            return json.load(f)
    return rev, load("services.bin"), load("alignments.bin")


def decode(s):
    values, value, shift = [], 0, 0
    for c in s:
        n = ord(c) - 63
        value |= (n & 31) << shift
        if n < 32:
            values.append(~(value >> 1) if value & 1 else value >> 1)
            value = shift = 0
        else:
            shift += 5
    x = y = 0
    pts = []
    for dx, dy in zip(values[::2], values[1::2]):
        x += dx
        y += dy
        pts.append([x / 1e5, y / 1e5])
    return pts


def km(a, b):
    return math.hypot((a[0] - b[0]) * 102.6, (a[1] - b[1]) * 110.9)


def poly_len(pts):
    return sum(km(p, q) for p, q in zip(pts, pts[1:]))


# ---------------------------------------------------------------- PDF stage
def import_pdfs(db, folder, stats):
    manifest = {}
    mpath = DATA / "manifest.json"
    if mpath.is_file():
        for p in json.loads(mpath.read_text(encoding="utf8")):
            manifest[(p["sha256"], p["pdf_page"])] = p.get("printed_candidate")
    for part in (1, 2):
        found = sorted(Path(folder).glob(f"*Part{part}.pdf"))
        if not found:
            stats["missing_pdf"] += 1
            continue
        file = found[0]
        sha = sha_file(file)
        have = db.execute("select count(*) from page where sha256=?", (sha,)).fetchone()[0]
        if have:
            stats["pages_cached"] += have
            continue
        import pymupdf
        with pymupdf.open(file) as doc:
            for i, page in enumerate(doc, 1):
                words = [list(w[:5]) for w in page.get_text("words")]
                db.execute("insert or replace into page values(?,?,?,?,?,?,?)",
                           (f"{sha}:{i}", sha, part, i, manifest.get((sha, i)), page.get_text(), json.dumps(words, ensure_ascii=False)))
            n = len(doc)
        db.execute("insert or replace into source_document values(?,?,?,?,?,?)",
                   (sha, part, file.name, n, "Vadodara Division WTT No. 99 w.e.f. 01-01-2026 (cover; currency unverified)", now()))
        stats["pages_read"] += n


def reference_rows(db):
    db.execute("delete from reference")
    for key, raw in db.execute("select id,words_json from page").fetchall():
        rows = collections.defaultdict(list)
        for w in json.loads(raw):
            rows[round(w[1] / 4)].append(w)
        for i, row in rows.items():
            row.sort(key=lambda w: w[0])
            txt = " ".join(w[4] for w in row)
            for cat, pattern in PATTERNS.items():
                if re.search(pattern, txt, re.I):
                    db.execute("insert or replace into reference values(?,?,?,?)", (key, cat, i, txt))


def store_extraction(db, result, stations):
    for t in ("wtt_table", "wtt_row", "wtt_column", "wtt_cell", "allowance"):
        db.execute("delete from " + t)
    db.execute("delete from gap where kind='ambiguous_cell'")
    for sp in result["tables"]:
        tid = sp["label_page"]["id"]
        pages = [part["page"]["id"] for part in sp["parts"]] or [tid]
        db.execute("insert into wtt_table values(?,?,?,?,?,?)", (tid, tid, json.dumps(pages), sp["direction"], sp["section"], len(sp["rows"])))
        kinds = []
        for i, l in enumerate(sp["labels"]):
            low = (l["raw"] or "").lower()
            if re.search(r"allow|recovery|provided", low) and not l["code"]:
                kind = "allowance"
            elif re.search(r"to\s*pa[gq]e", low) and not l["code"]:
                kind = "continuation_ref"
            else:
                kind = "station"
            kinds.append(kind)
            db.execute("insert into wtt_row values(?,?,?,?,?,?,?,?,?)",
                       (tid, i, l["raw"], l["code"], l["method"], l["confidence"], l["km"], l["km_inter"], kind))
        for part in sp["parts"]:
            pid = part["page"]["id"]
            for j, c in enumerate(part["cols"]):
                cid = f"{pid}:{j}"
                f = c["fields"]
                mask, dkind = parse_days(f.get("days"))
                db.execute("insert into wtt_column values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                           (cid, tid, pid, j, c["number"], sp["direction"], c["title"], category_of(c["title"]), f.get("days"), mask, dkind,
                            f.get("from_page"), f.get("to_page"), f.get("speed"), f.get("load"), f.get("composition"), f.get("traction"),
                            json.dumps(c["header_box"])))
                for row, cell in c["visits"]:
                    for k in ("a", "d"):
                        if k in cell:
                            secs, w = cell[k]
                            if kinds[row] == "allowance":
                                db.execute("insert into allowance values(?,?,?,?,?,?,?)",
                                           (f"{cid}:{row}:{k}", cid, c["number"],
                                            "engineering_allowance_candidate" if k == "a" else "traffic_recovery_candidate",
                                            secs, sp["labels"][row]["raw"], "pending_review_excluded_from_movement"))
                            elif kinds[row] == "station":
                                db.execute("insert into wtt_cell values(?,?,?,?,?,?,?,?)",
                                           (f"{cid}:{row}:{k}", cid, tid, row, k, secs, json.dumps([round(v, 1) for v in w[:4]]), "provisional"))
                        if k + "_ambiguous" in cell:
                            db.execute("insert into gap values(?,?,?,?,?,?)", ("ambiguous_cell", c["number"], None, None, f"{cid}:{row}:{k}",
                                                                                 f"{cell[k + '_ambiguous']} candidate times"))


# ---------------------------------------------------------------- build stage
def corrections(db):
    out = collections.defaultdict(dict)
    for target, field, value in db.execute("select target,field,value from correction"):
        out[target][field] = value
    return out


def build_visits(db, stats):
    db.execute("delete from visit")
    db.execute("delete from gap where kind not in ('ambiguous_cell')")
    fix = corrections(db)
    rows = {(t, r): (code, kind, km_, raw) for t, r, code, kind, km_, raw in db.execute("select table_id,row,code,row_kind,km,label_raw from wtt_row")}
    cells = collections.defaultdict(dict)
    for cid, row, kind, secs in db.execute("select column_id,row,kind,raw_seconds from wtt_cell"):
        target = f"{cid}:{row}:{kind}"
        if fix.get(target, {}).get("exclude") == "1":
            stats["cells_excluded_by_correction"] += 1
            continue
        if "seconds" in fix.get(target, {}):
            secs = int(fix[target]["seconds"])
        cells[cid].setdefault(row, {})[kind] = secs
    for cid, tid, num, direction in db.execute("select id,table_id,train_no,direction from wtt_column").fetchall():
        seq, day, last = 0, 0, None
        for row in sorted(cells.get(cid, {})):
            cell = cells[cid][row]
            code, rkind, km_, raw = rows.get((tid, row), (None, "station", None, ""))
            rfix = fix.get(f"{tid}:{row}", {})
            code = rfix.get("station", code)
            arr, dep = cell.get("a"), cell.get("d")
            # Day rollover: times run down the column; a drop of >6 h is midnight.
            abs_ = []
            bad = False
            for t in (arr, dep):
                if t is None:
                    abs_.append(None)
                    continue
                if last is not None:
                    if t + day * 86400 < last:
                        if last - (t + day * 86400) > 6 * 3600:
                            day += 1
                        else:
                            bad = True
                            break
                abs_.append(t + day * 86400)
                last = t + day * 86400
            if bad:
                db.execute("insert into gap values(?,?,?,?,?,?)", ("non_monotonic_time", num, code, None, f"{cid}:{row}", "time earlier than previous row"))
                stats["visits_non_monotonic"] += 1
                continue
            a_, d_ = abs_
            if a_ is not None and d_ is not None:
                kind = "halt"
            else:
                kind = "timing_single"
            status = "provisional" if code else "unmatched_station"
            ev = json.dumps({"cell": f"{cid}:{row}", "label": (raw or "")[:80]})
            db.execute("insert into visit values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (f"{cid}:{row}", cid, num, seq, row, code, a_, d_, kind, day, km_, direction, status, ev))
            seq += 1
    # Single-time rows inside a column are passes; at the ends, start/terminate.
    for cid, in db.execute("select distinct column_id from visit").fetchall():
        vs = db.execute("select id,arr,dep,kind from visit where column_id=? order by seq", (cid,)).fetchall()
        for i, (vid, a_, d_, kind) in enumerate(vs):
            if kind != "timing_single":
                continue
            if i == 0:
                new = "first_in_table" if d_ is not None else "arrival_only"
            elif i == len(vs) - 1:
                new = "last_in_table" if a_ is not None else "departure_only"
            else:
                new = "pass"
            db.execute("update visit set kind=? where id=?", (new, vid))


class Geometry:
    def __init__(self, stations, rails):
        self.st, self.rails = stations, rails
        self.paths = {}
        self.graph = collections.defaultdict(dict)
        for k in rails["routes"]:
            a, b = k.split("-", 1)
            if a in stations and b in stations and self.inside(a) and self.inside(b):
                pts = self.direct(a, b)
                if pts:
                    self.graph[a][b] = self.graph[b][a] = poly_len(pts)

    def inside(self, c):
        x, y = self.st[c][:2]
        return BBOX[0] - .6 < x < BBOX[2] + .6 and BBOX[1] - .6 < y < BBOX[3] + .6

    @functools.lru_cache(None)
    def line(self, n):
        return decode(self.rails["lines"][n - 1])

    @functools.lru_cache(None)
    def direct(self, a, b):
        key = "-".join(sorted([a, b]))
        seq = self.rails["routes"].get(key)
        if not seq or a == b:
            return None
        xy = []
        for n in seq:
            if self.rails["flags"][abs(n) - 1] & 32:
                return None
            pts = self.line(abs(n))[::1 if n > 0 else -1]
            if xy and km(xy[-1], pts[0]) > .15:
                return None
            xy.extend(pts)
        left, right = sorted([a, b])
        if len(xy) < 2 or max(km(xy[0], self.st[left]), km(xy[-1], self.st[right])) > 1.5:
            return None
        return tuple(map(tuple, xy))

    def route(self, a, b):
        """Sorted key and stored geometry; composes adjacent mapped links only when the
        composed track is not much longer than the straight distance."""
        key = "-".join(sorted([a, b]))
        if key in self.paths:
            return key
        if a == b or a not in self.st or b not in self.st:
            return None
        pts = self.direct(a, b)
        hops = 1
        if not pts:
            dist, prev, done = {a: 0.0}, {}, set()
            heap = [(0.0, a)]
            while heap:
                d, u = heapq.heappop(heap)
                if u in done:
                    continue
                done.add(u)
                if u == b or d > 250:
                    break
                for v, w in self.graph[u].items():
                    if d + w < dist.get(v, 1e9):
                        dist[v], prev[v] = d + w, u
                        heapq.heappush(heap, (d + w, v))
            if b not in dist:
                return None
            chain = [b]
            while chain[-1] != a:
                chain.append(prev[chain[-1]])
            chain.reverse()
            hops = len(chain) - 1
            straight = km(self.st[a], self.st[b])
            if hops > 8 or dist[b] > 1.45 * straight + 4:
                return None
            pts = []
            for u, v in zip(chain, chain[1:]):
                seg = list(self.direct(u, v))
                if [u, v] != sorted([u, v]):
                    seg.reverse()
                pts.extend(seg if not pts else seg[1:])
            pts = tuple(map(tuple, pts))
        left, _ = sorted([a, b])
        if left != a and hops > 1:
            pts = tuple(reversed(pts))  # stored in sorted-key orientation
        self.paths[key] = {"pts": [[round(x, 5), round(y, 5)] for x, y in pts], "hops": hops, "km": round(poly_len(pts), 2)}
        return key


TR_CATEGORY = {"MEX": "Mail/Express", "SUF": "Superfast", "PAS": "Passenger", "MEMU": "MEMU", "TOD": "Special", "DMU": "DEMU",
               "AMTB": "Amrit Bharat", "VNDB": "Vande Bharat", "RAJ": "Rajdhani", "VNDM": "Vande Bharat", "JSH": "Shatabdi",
               "SHT": "Shatabdi", "DRNT": "Duronto", "GBR": "Garib Rath", "HSP": "Special", "EMU": "EMU"}


def station_corridor(stations, code):
    return corridor(stations, code, code)


def corridor(stations, a, b):
    def c(code):
        x, y = stations[code][:2]
        if y < 22.31 and abs(x - (72.84 + (y - 21.20) * .32)) < .14:
            return "Surat – Bharuch – Vadodara"
        if 22.28 <= y < 23.13 and abs(x - (73.18 - (y - 22.3) * .85)) < .16:
            return "Vadodara – Anand – Ahmedabad"
        if 22.29 <= y < 22.87 and abs(x - (73.18 + (y - 22.3) * .83)) < .15:
            return "Vadodara – Godhra"
        return "Branch lines"
    ca, cb = c(a), c(b)
    if ca == cb:
        return ca
    if "Branch lines" in (ca, cb):
        return "Branch lines"
    return ca if a in ("BRC",) else cb if b in ("BRC",) else ca


def rotate(mask, k):
    k %= 7
    return ((mask << k) | (mask >> (7 - k))) & 127 if k else mask


def resolve_calendar(num, station, t, mask, services, stats):
    """Running days for a WTT column, as a weekday mask for the column's own first day.

    Evidence (see MILESTONE_1B_REPORT.md): WTT 'Days of operation' equal the TrainRadar
    origin mask rotated by the TrainRadar day offset at this division, i.e. they are
    local days of the printed timings, not origin days.  Returns (mask, label) or None.
    """
    if mask == 127:
        return 127, "WTT daily"
    if mask:
        return mask, "WTT days (local)"
    svc = services.get(num)
    if not svc:
        return None
    anchors = [m * 60 for code, arr, dep, *_ in svc[4] for m in (arr, dep) if code == station and m is not None]
    days = {(m - t % 86400 + 43200) // 86400 for m in anchors}
    if len(days) != 1:
        stats["calendar_tr_offset_ambiguous"] += 1
        return None
    off = days.pop()
    return rotate(svc[3], off), f"TrainRadar days rotated +{off} d"


def merge_same_station(vs):
    """Consecutive rows naming one station (e.g. junction + yard line) form one halt."""
    out = []
    for v in vs:
        v = list(v)
        if out and v[1] and out[-1][1] == v[1]:
            prev = out[-1]
            prev[3] = v[3] if v[3] is not None else (v[2] if v[2] is not None else prev[3])
            if prev[2] is None:
                prev[2] = v[2]
            prev[4] = "halt"
            continue
        out.append(v)
    return out


def row_key(visit_id):
    """visit id '<sha>:<page>:<col>:<row>' -> (page id, row) is not table-unique; use column table."""
    return visit_id.rsplit(":", 2)[0], int(visit_id.rsplit(":", 1)[1])


def build_legs(db, stations, services, geo, stats, excluded=frozenset(), bad_rows=frozenset()):
    db.execute("delete from leg")
    allowed = {c for c, v in stations.items() if BBOX[0] < v[0] < BBOX[2] and BBOX[1] < v[1] < BBOX[3]}
    cols = {r[0]: r for r in db.execute("select id,train_no,days_mask,direction,category,table_id from wtt_column")}
    parts = dict(db.execute("select sha256, part from source_document"))
    legs = []
    good_rows = stats.setdefault("_good_rows", collections.Counter()) if isinstance(stats, dict) else collections.Counter()
    wtt_trains = set()
    calendar_check = collections.Counter()
    for cid, (_, num, mask, direction, cat, table_id) in cols.items():
        if not re.fullmatch(r"\d{5}", num or ""):
            db.execute("insert into gap values(?,?,?,?,?,?)", ("unreadable_train_number", num, None, None, cid, None))
            stats["columns_unreadable_number"] += 1
            continue
        vs = db.execute("select id,station,arr,dep,kind,day_offset,row from visit where column_id=? order by seq", (cid,)).fetchall()
        vs = [(v[0], None if v[1] in excluded or (table_id, v[6]) in bad_rows else v[1], *v[2:]) for v in vs]
        merged = merge_same_station(vs)
        stats["same_station_rows_merged"] += len(vs) - len(merged)
        vs = merged
        anchors = [v for v in vs if v[1]]
        if len(anchors) < 2:
            if vs:
                db.execute("insert into gap values(?,?,?,?,?,?)", ("column_without_two_mapped_stations", num, None, None, cid, f"{len(vs)} timed rows"))
                stats["columns_unmappable"] += 1
            continue
        first = anchors[0]
        t0 = first[3] if first[3] is not None else first[2]
        cal = resolve_calendar(num, first[1], t0, mask, services, stats)
        svc = services.get(num)
        if mask and mask != 127 and svc:
            calendar_check["wtt_eq_tr" if mask == svc[3] else "wtt_ne_tr"] += 1
        if not cal:
            db.execute("insert into gap values(?,?,?,?,?,?)", ("running_days_unresolved", num, None, None, cid, "no parsable WTT days and no TrainRadar calendar"))
            stats["columns_no_calendar"] += 1
            continue
        lmask, label = cal
        offset = 0
        for i in range(len(vs) - 1):
            u = vs[i]
            if not u[1]:
                continue
            # next mapped anchor; tolerate up to two unmatched timing rows in between
            j = i + 1
            while j < len(vs) and not vs[j][1]:
                j += 1
            if j >= len(vs):
                break
            v = vs[j]
            bridged = j - i - 1
            if bridged > 2:
                db.execute("insert into gap values(?,?,?,?,?,?)", ("too_many_unmatched_rows", num, u[1], v[1], cid, f"{bridged} rows"))
                continue
            start = u[3] if u[3] is not None else u[2]
            end = v[2] if v[2] is not None else v[3]
            if start is None or end is None or not (0 < end - start <= 4 * 3600):
                db.execute("insert into gap values(?,?,?,?,?,?)", ("invalid_leg_time", num, u[1], v[1], cid, None))
                continue
            dwell = (v[3] - v[2]) if (v[2] is not None and v[3] is not None and j < len(vs) - 1) else 0
            if not (0 <= dwell <= 3 * 3600):
                dwell = 0
            if u[1] not in allowed or v[1] not in allowed:
                db.execute("insert into gap values(?,?,?,?,?,?)", ("outside_display_extent", num, u[1], v[1], cid, None))
                continue
            key = geo.route(u[1], v[1])
            if not key:
                db.execute("insert into gap values(?,?,?,?,?,?)", ("no_connected_geometry", num, u[1], v[1], cid, None))
                stats["legs_no_geometry"] += 1
                continue
            kmh = geo.paths[key]["km"] / ((end - start) / 3600)
            if kmh > 180 or (kmh < 2 and geo.paths[key]["km"] > 2):
                db.execute("insert into gap values(?,?,?,?,?,?)", ("implausible_speed", num, u[1], v[1], f"{table_id}|{u[6]}|{v[6]}", f"{kmh:.0f} km/h"))
                stats["legs_implausible_speed"] += 1
                continue
            good_rows[(table_id, u[6])] += 1
            good_rows[(table_id, v[6])] += 1
            ev = f"WTT {u[0]} → {v[0]}"
            short = f"WTT Part {parts.get(u[0].split(':')[0], '?')} · PDF p.{u[0].split(':')[1]} · col {int(u[0].split(':')[2]) + 1} · rows {u[6] + 1}→{v[6] + 1}" + (f" · {bridged} unmatched timing row(s) bridged" if bridged else "")
            legs.append([num, cid, u[1], v[1], start + offset, end + offset, dwell, lmask, label, "WTT provisional", key,
                         corridor(stations, u[1], v[1]), bridged, ev, v[4], short + (f" · {bridged} unmatched row(s) bridged" if bridged else "")])
            wtt_trains.add(num)
    stats["calendar_check"] = dict(calendar_check)
    # TrainRadar fallback: only services with no WTT leg at all, and only between stations of the
    # Vadodara division (TrainRadar division field) or stations matched in the WTT.
    division = {c for c in allowed if len(stations[c]) > 4 and stations[c][4] == "BRC"}
    division |= {c for (c,) in db.execute("select distinct code from wtt_row where code is not null")} & allowed
    for num, svc in services.items():
        if num in wtt_trains:
            continue
        stops = svc[4]
        added = False
        for u, v in zip(stops, stops[1:]):
            if u[0] not in division or v[0] not in division or u[2] is None or v[1] is None:
                continue
            start, end = u[2] * 60, v[1] * 60
            if not (0 < end - start <= 4 * 3600):
                continue
            key = geo.route(u[0], v[0])
            if not key:
                continue
            dwell = max(0, (v[2] - v[1]) * 60) if v[2] is not None else 0
            legs.append([num, "TR", u[0], v[0], start, end, min(dwell, 3600), svc[3], "TrainRadar calendar", "TrainRadar fallback", key,
                         corridor(stations, u[0], v[0]), 0, f"TrainRadar {UPSTREAM_SHA[:10]}", "halt" if dwell else "stop",
                         f"TrainRadar {UPSTREAM_SHA[:10]} public timetable (pjay-in archive)"])
            added = True
        if added:
            stats["fallback_trains"] += 1
    seen = set()
    out = []
    for l in legs:
        k = (l[0], l[2], l[3], l[4], l[7])
        if k in seen:
            stats["duplicate_legs_dropped"] += 1
            continue
        seen.add(k)
        out.append(l)
    db.executemany("insert into leg(train_no,variant,a,b,start,end,dwell,mask,calendar,source,path_key,corridor,bridged,evidence) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [l[:14] for l in out])
    return out


def clip_ring(ring, box):
    """Sutherland-Hodgman clip of a polygon ring to an axis-aligned box."""
    x0, y0, x1, y1 = box
    edges = [(lambda p: p[0] >= x0, lambda p, q: (x0, p[1] + (q[1] - p[1]) * (x0 - p[0]) / (q[0] - p[0]))),
             (lambda p: p[0] <= x1, lambda p, q: (x1, p[1] + (q[1] - p[1]) * (x1 - p[0]) / (q[0] - p[0]))),
             (lambda p: p[1] >= y0, lambda p, q: (p[0] + (q[0] - p[0]) * (y0 - p[1]) / (q[1] - p[1]), y0)),
             (lambda p: p[1] <= y1, lambda p, q: (p[0] + (q[0] - p[0]) * (y1 - p[1]) / (q[1] - p[1]), y1))]
    pts = [tuple(p) for p in ring]
    for inside, cut in edges:
        if not pts:
            break
        out = []
        for i, q in enumerate(pts):
            p = pts[i - 1]
            if inside(q):
                if not inside(p):
                    out.append(cut(p, q))
                out.append(q)
            elif inside(p):
                out.append(cut(p, q))
        pts = out
    return pts


def basemap(rails, land_path):
    lines = []
    for enc in rails["lines"]:
        pts = decode(enc)
        if any(BBOX[0] - .3 < x < BBOX[2] + .3 and BBOX[1] - .3 < y < BBOX[3] + .3 for x, y in pts):
            lines.append([[round(x, 4), round(y, 4)] for x, y in pts[::2] + [pts[-1]]])
    land = []
    box = (BBOX[0] - 1.5, BBOX[1] - 1.5, BBOX[2] + 1.5, BBOX[3] + 1.5)
    try:
        g = json.loads(Path(land_path).read_text(encoding="utf8"))
        for poly in g["coordinates"]:
            ring = clip_ring(poly[0], box)
            if len(ring) >= 3:
                land.append([[round(x, 3), round(y, 3)] for x, y in ring])
    except (OSError, KeyError, ValueError):
        pass
    return lines, land


def build_snapshot(db, upstream_root, stats):
    rev, network, rails = load_upstream(upstream_root)
    stations, services = network["stations"], {s[0]: s for s in network["trains"]}
    build_visits(db, stats)
    geo = Geometry(stations, rails)
    # Pass 1 finds stations whose TrainRadar position contradicts the WTT timings
    # (most legs touching them imply impossible speeds); pass 2 treats them as unmatched.
    probe = collections.Counter()
    build_legs(db, stations, services, geo, probe)
    bad, total = collections.Counter(), collections.Counter()
    for a, b in db.execute("select a,b from gap where kind='implausible_speed'"):
        bad[a] += 1
        bad[b] += 1
    for a, b in db.execute("select a,b from leg where source like 'WTT%'"):
        total[a] += 1
        total[b] += 1
    excluded = frozenset(c for c, n in bad.items() if n >= 5 and n > total[c])
    bad_row, good_row = collections.Counter(), probe.pop("_good_rows", collections.Counter())
    for ref, in db.execute("select ref from gap where kind='implausible_speed'"):
        t, ra, rb = ref.split("|")
        bad_row[(t, int(ra))] += 1
        bad_row[(t, int(rb))] += 1
    bad_rows = frozenset(k for k, n in bad_row.items() if n >= 3 and n > good_row[k])
    db.execute("delete from gap where kind not in ('ambiguous_cell','non_monotonic_time')")
    for c in sorted(excluded):
        db.execute("insert into gap values(?,?,?,?,?,?)", ("station_position_conflict", None, c, None, "TrainRadar coordinate",
                                                         f"{bad[c]} implausible vs {total[c]} plausible legs; treated as unmatched"))
    for t, r in sorted(bad_rows):
        code = db.execute("select code from wtt_row where table_id=? and row=?", (t, r)).fetchone()
        db.execute("insert into gap values(?,?,?,?,?,?)", ("row_match_conflict", None, code[0] if code else None, None, f"{t}|{r}",
                                                         f"{bad_row[(t, r)]} implausible vs {good_row[(t, r)]} plausible legs; row treated as unmatched"))
    stats["stations_position_conflict"] = len(excluded)
    stats["rows_match_conflict"] = len(bad_rows)
    legs = build_legs(db, stations, services, geo, stats, excluded, bad_rows)
    stats.pop("_good_rows", None)
    db.execute("delete from section")
    for k, p in geo.paths.items():
        a, b = k.split("-", 1)
        db.execute("insert into section values(?,?,?,?,?,?,?)", (k, a, b, p["km"], p["hops"], json.dumps(p["pts"]), f"TrainRadar {rev[:10]} OSM/ODbL"))
    used = sorted({c for l in legs for c in (l[2], l[3])})
    wtt_codes = {c for (c,) in db.execute("select distinct code from wtt_row where code is not null")}
    wtt_rows = collections.Counter(c for (c,) in db.execute("select code from wtt_row where code is not null"))
    db.execute("delete from station")
    for c in sorted(set(used) | wtt_codes):
        if c in stations:
            s = stations[c]
            db.execute("insert into station values(?,?,?,?,?,?,?,?,?)", (c, s[2], s[0], s[1], s[3] if len(s) > 3 else None,
                       s[4] if len(s) > 4 else None, f"TrainRadar {rev[:10]} (OSM)", wtt_rows.get(c, 0), "mapped" if c in used else "not_on_mapped_leg"))
    # Train metadata: WTT first, TrainRadar name/category as labelled fallback.
    trains = {}
    for num, cat, title, days_raw, load, speed, comp in db.execute(
            "select train_no,category,title_raw,days_raw,load,speed,composition from wtt_column"):
        t = trains.setdefault(num, {"wtt": True, "category": None, "title": [], "days": [], "load": [], "speed": [], "composition": []})
        t["category"] = t["category"] or cat
        for f, v in (("title", title), ("days", days_raw), ("load", load), ("speed", speed), ("composition", comp)):
            if v and v not in t[f] and len(t[f]) < 3:
                t[f].append(v)
    meta = {}
    used_set = set(used)
    for num in {l[0] for l in legs}:
        t = trains.get(num, {"wtt": False})
        svc = services.get(num)
        meta[num] = {
            "name": svc[1] if svc else None,
            "category": t.get("category") or (TR_CATEGORY.get(svc[2], svc[2]) if svc else None),
            "category_source": "WTT header" if t.get("category") else ("TrainRadar" if svc else None),
            "wtt": t.get("wtt", False),
            "wtt_title": " / ".join(t.get("title", [])) or None,
            "wtt_days": " / ".join(t.get("days", [])) or None,
            "load": " / ".join(t.get("load", [])) or None,
            "speed": " / ".join(t.get("speed", [])) or None,
            "composition": " / ".join(t.get("composition", [])) or None,
            # TrainRadar day number (0 = origin day) at stations in view: used only to
            # suggest the run start date for a user-initiated live-report check.
            "tr_days": {code: (dep if dep is not None else arr) // 1440 for code, arr, dep, *_ in (svc[4] if svc else [])
                        if code in used_set and (dep if dep is not None else arr) is not None},
            "origin": svc[4][0][0] if svc else None,
        }
    facilities = collections.defaultdict(list)
    names = {c: Matcher.norm(stations[c][2]) for c in used}
    for page, cat, line, txt in db.execute("select page,category,line,raw_text from reference where category in ('facilities','infrastructure')"):
        low = Matcher.norm(txt)
        for c, n in names.items():
            if len(n) >= 5 and n in low and len(facilities[c]) < 6:
                facilities[c].append({"page": page.split(":")[1] if ":" in page else page, "category": cat, "text": txt[:160]})
    lines, land = basemap(rails, upstream_root / "public/data/land.geojson")
    counts = {
        "pdf_pages": db.execute("select count(*) from page").fetchone()[0],
        "wtt_tables": db.execute("select count(*) from wtt_table").fetchone()[0],
        "wtt_columns": db.execute("select count(*) from wtt_column").fetchone()[0],
        "wtt_trains": db.execute("select count(distinct train_no) from wtt_column").fetchone()[0],
        "wtt_station_rows": db.execute("select count(*) from wtt_row where row_kind='station'").fetchone()[0],
        "wtt_station_rows_matched": db.execute("select count(*) from wtt_row where row_kind='station' and code is not null").fetchone()[0],
        "wtt_stations": len(wtt_codes),
        "stations_mapped": len(used),
        "timing_cells": db.execute("select count(*) from wtt_cell").fetchone()[0],
        "visits": db.execute("select count(*) from visit").fetchone()[0],
        "visits_matched": db.execute("select count(*) from visit where station is not null").fetchone()[0],
        "passes": db.execute("select count(*) from visit where kind='pass'").fetchone()[0],
        "halts": db.execute("select count(*) from visit where kind='halt'").fetchone()[0],
        "allowance_cells": db.execute("select count(*) from allowance").fetchone()[0],
        "sections": len(geo.paths),
        "legs": len(legs),
        "wtt_legs": sum(l[9].startswith("WTT") for l in legs),
        "fallback_legs": sum(l[9].startswith("TrainRadar") for l in legs),
        "trains_mapped": len({l[0] for l in legs}),
        "wtt_trains_mapped": len({l[0] for l in legs if l[9].startswith("WTT")}),
        "fallback_trains": len({l[0] for l in legs if l[9].startswith("TrainRadar")}),
        "gaps": dict(db.execute("select kind,count(*) from gap group by kind").fetchall()),
        "corrections": db.execute("select count(*) from correction").fetchone()[0],
    }
    payload = {
        "meta": {"built_at": now(), "edition": "Vadodara Division WTT No. 99 (w.e.f. 01-01-2026) — provisional, unreviewed extraction",
                 "upstream": rev, "counts": counts, "bbox": BBOX,
                 "legend": ["WTT provisional", "TrainRadar fallback"]},
        "stations": {c: [round(stations[c][0], 5), round(stations[c][1], 5), stations[c][2], wtt_rows.get(c, 0),
                         station_corridor(stations, c)] for c in used},
        "paths": {k: p["pts"] for k, p in geo.paths.items()},
        # leg: number, from, to, start s, end s, dwell at to, weekday mask (bit0=Sun) for leg's day 0,
        #      source 0=WTT 1=TrainRadar, path key, corridor, calendar label, evidence, kind at 'to', variant
        "legs": [[l[0], l[2], l[3], l[4], l[5], l[6], l[7], 0 if l[9].startswith("WTT") else 1, l[10], l[11], l[8], l[15], l[14], l[1]] for l in legs],
        "trains": meta,
        "facilities": facilities,
        "basemap": {"rails": lines, "land": land},
    }
    db.execute("insert or replace into snapshot values(1,?,?)", (now(), json.dumps(payload, separators=(",", ":"), ensure_ascii=False)))
    return counts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdfs", type=Path, default=SOURCE.parent)
    ap.add_argument("--trainradar", type=Path, default=Path(os.environ.get("BRC_TRAINRADAR", REF_DEFAULT)))
    ap.add_argument("--snapshot-only", action="store_true", help="apply corrections and rebuild the snapshot without re-extracting")
    args = ap.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=60)
    db.executescript(SCHEMA)
    stats = collections.Counter()
    started = now()
    t = time.time()
    db.execute("begin immediate")
    try:
        if not args.snapshot_only:
            import_pdfs(db, args.pdfs, stats)
            reference_rows(db)
            _, network, _ = load_upstream(args.trainradar)
            pages = [dict(id=i, part=p, pdf_page=n, words=json.loads(w)) for i, p, n, w in
                     db.execute("select id,part,pdf_page,words_json from page order by part,pdf_page")]
            result = extract_pages(pages, Matcher(network["stations"]))
            stats.update({"extract_" + k: v for k, v in result["stats"].items()})
            store_extraction(db, result, network["stations"])
        counts = build_snapshot(db, args.trainradar, stats)
        summary = {"counts": counts, "stats": {k: v for k, v in stats.items()}, "seconds": round(time.time() - t, 1)}
        db.execute("insert into import_run(started,finished,mode,summary) values(?,?,?,?)",
                   (started, now(), "snapshot-only" if args.snapshot_only else "full", json.dumps(summary)))
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
