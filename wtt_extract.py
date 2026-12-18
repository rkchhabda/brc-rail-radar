"""WTT grid extraction v2 (Milestone 1B).

Works on cached PyMuPDF word boxes. Timetable pages come as spreads: a *label
page* carries the station column, the A/D marker column and some train
columns; the facing *continuation page* carries further train columns on the
same printed rows but no station labels. Continuation rows are mapped through a
fitted linear y-transform. Nothing is guessed: a cell that cannot be read
uniquely is skipped and counted.
"""
import collections
import difflib
import re

TIME = re.compile(r"(\d{1,2}):([0-5]\d)(?::([0-5]\d))?")
KM = re.compile(r"\d{1,4}\.\d{1,2}")
NUMBER = re.compile(r"\d{5}")
NUMBERISH = re.compile(r"(?=(?:\D*\d){4})[0-9A-Za-z]{5}")
STRIP = "*#$@'`\".,;~-_|()[]{}!^"
# Classification marks printed beside station names; never station codes here.
STOP = {"III", "II", "I", "IV", "SPL", "D", "A", "B", "C", "JN", "NO", "BR", "KM", "MB", "LC", "PH", "RLY", "CABIN", "HM", "KMPH"}
DAYS = {"M": 1, "MO": 1, "MON": 1, "TU": 2, "TUE": 2, "W": 3, "WE": 3, "WED": 3, "TH": 4, "THU": 4,
        "F": 5, "FR": 5, "FRI": 5, "SA": 6, "SAT": 6, "SU": 0, "SUN": 0}
DIGIT_LETTER = str.maketrans({"0": "o", "1": "l", "5": "s", "8": "b", "6": "g", "4": "a", "#": ""})
CATEGORIES = [("Rajdhani", r"rajdhani"), ("Shatabdi", r"shatabdi"), ("Vande Bharat", r"vande"), ("Duronto", r"duro"),
              ("Garib Rath", r"garib"), ("Tejas", r"tejas"), ("MEMU", r"memu"), ("DEMU", r"demu"), ("EMU", r"\bemu"),
              ("Superfast", r"\bs\.?f\b|superfast"), ("Mail/Express", r"\bexp|\besp\b|mail|express"),
              ("Passenger", r"\bpass\b|passenger"), ("Special", r"\bspl\b|special"), ("Freight", r"goods|freight|container")]


def seconds(text):
    t = text.strip(STRIP)
    m = TIME.fullmatch(t)
    if not m or int(m[1]) >= 24:
        return None
    return int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3] or 0)


def yc(w):
    return (w[1] + w[3]) / 2


def xc(w):
    return (w[0] + w[2]) / 2


def marker_column(words):
    bins = collections.defaultdict(list)
    for w in words:
        if w[4].lower() in ("a", "d"):
            bins[round(w[0] / 4)].append(w)
    best = []
    for b in list(bins):
        group = bins.get(b - 1, []) + bins[b] + bins.get(b + 1, [])
        if len(group) > len(best):
            best = group
    if len(best) < 6:
        return None, []
    best.sort(key=yc)
    xs = sorted(w[0] for w in best)
    return xs[len(xs) // 2], best


def station_rows(markers):
    rows, i = [], 0
    while i < len(markers):
        m = markers[i]
        kind = m[4].lower()
        nxt = markers[i + 1] if i + 1 < len(markers) else None
        if kind == "a" and nxt and nxt[4].lower() == "d" and 4 < yc(nxt) - yc(m) < 21:
            rows.append({"a": yc(m), "d": yc(nxt)})
            i += 2
        else:
            rows.append({"a": yc(m) if kind == "a" else None, "d": yc(m) if kind == "d" else None})
            i += 1
    pairs = sum(1 for r in rows if r["a"] is not None and r["d"] is not None)
    return rows if pairs >= 3 else []


def fit_transform(src_rows, words):
    """Fit y' = s*y + off between a label page's rows and a facing page's time rows."""
    ys = sorted(yc(w) for w in words if seconds(w[4]) is not None)
    clusters = []
    for y in ys:
        if clusters and y - clusters[-1][-1] < 2.5:
            clusters[-1].append(y)
        else:
            clusters.append([y])
    centres = [sum(c) / len(c) for c in clusters]
    anchors = [y for r in src_rows for y in (r["a"], r["d"]) if y is not None]
    if len(centres) < 3 or not anchors:
        return None
    best = (0, 1, 0)
    for si in range(-25, 26):
        s = 1 + si * 0.002
        votes = collections.Counter(round((c - s * q) * 2) for c in centres for q in anchors if abs(c - s * q) <= 80)
        for key, _ in votes.most_common(4):
            off = key / 2
            hit = sum(1 for c in centres if min(abs(s * q + off - c) for q in anchors) < 2.5)
            if hit > best[0]:
                best = (hit, s, off)
    hit, s, off = best
    if hit < max(3, 0.7 * len(centres)):
        return None
    return s, off, hit, len(centres)


def lines_of(words, tol=3.5):
    out = []
    for w in sorted(words, key=yc):
        if out and abs(yc(w) - out[-1][0]) < tol:
            out[-1][1].append(w)
        else:
            out.append([yc(w), [w]])
    return [(y, sorted(ws, key=lambda w: w[0])) for y, ws in out]


def parse_days(raw):
    text = (raw or "").upper().replace("5", "S").replace("0", "O").replace("#", "S").replace("$", "S")
    text = re.sub(r"[^A-Z,.;:&/< ]", "", text)
    compact = re.sub(r"[\s.:;]", "", text)
    if not compact:
        return None, None
    if re.fullmatch(r"D[A-Z]{1,4}Y", compact) or "DAILY" in compact:
        return 127, "daily"
    except_ = False
    m = re.match(r"E[SXKIE<]{0,2}[:\s]*C?[:\s]*L?[.:;\s]*", text)
    if m and m.end() >= 3 and re.match(r"E[A-Z<]{0,3}[CL]", compact):
        except_ = True
        text = text[m.end():]
    fix = {"TB": "TH", "TBU": "TH", "TII": "TH", "THU": "TH", "TV": "TU", "FRL": "FR", "FRI": "FR", "MOD": "MO", "MON": "MO", "SV": "SU",
           "SUN": "SU", "WED": "WE", "TUE": "TU", "SAT": "SA", "S": "SA"}
    tokens = [t for t in re.split(r"[,&/.;: ]+", text) if t]
    mask = 0
    for t in tokens:
        t = fix.get(t, t)
        if t not in DAYS:
            return None, None
        mask |= 1 << DAYS[t]
    if not mask:
        return None, None
    return (127 & ~mask if except_ else mask), ("except" if except_ else "weekdays")


def category_of(raw):
    low = (raw or "").lower()
    for name, pat in CATEGORIES:
        if re.search(pat, low):
            return name
    return None


class Matcher:
    """Station label lines -> TrainRadar codes, with method and confidence."""

    def __init__(self, stations):
        self.known = {c: v for c, v in stations.items() if 71 < v[0] < 75.5 and 20 < v[1] < 25}
        self.names = collections.defaultdict(set)
        for code, v in self.known.items():
            n = self.norm(v[2])
            if len(n) >= 3:
                self.names[n].add(code)
        self.name_list = list(self.names)

    @staticmethod
    def norm(name):
        n = (name or "").lower().translate(DIGIT_LETTER)
        n = re.sub(r"\b(junction|jn|halt|cabin|spl|yard)\b\.?", " ", n)
        n = re.sub(r"\brd\b\.?", "road", n)
        return re.sub(r"\s+", " ", re.sub(r"[^a-z ]", "", n)).strip()

    def line_hits(self, text):
        """All candidate stations named on one printed label line."""
        hits = []
        for c in re.findall(r"\(([A-Z]{2,5})\)?", text):
            if c not in STOP and c in self.known:
                hits.append((c, "code", 1.0))
        # Name windows: printed English names precede (Spl)/(B)/(D)/Jn.
        clean = re.sub(r"\([^)]*\)?", " ", text)
        tokens = [t.strip(STRIP) for t in clean.split()]
        tokens = [t for t in tokens if len(t) >= 2 and sum(ch.isalpha() for ch in t) >= 2]
        for size in (3, 2, 1):
            for i in range(len(tokens) - size + 1):
                cand = self.norm(" ".join(tokens[i:i + size]))
                if len(cand) < 4:
                    continue
                if cand in self.names and len(self.names[cand]) == 1:
                    hits.append((next(iter(self.names[cand])), "name", 0.97))
                    continue
                close = difflib.get_close_matches(cand, self.name_list, n=2, cutoff=0.72)
                if close and len(self.names[close[0]]) == 1:
                    r1 = difflib.SequenceMatcher(None, cand, close[0]).ratio()
                    r2 = difflib.SequenceMatcher(None, cand, close[1]).ratio() if len(close) > 1 else 0
                    if r1 - r2 >= 0.05 and (r1 >= 0.8 or len(cand) >= 5):
                        hits.append((next(iter(self.names[close[0]])), "name_fuzzy", round(r1, 3)))
        if not any(h[1] == "code" for h in hits):
            for t in re.findall(r"\b[A-Z]{2,5}\b", text):
                if t not in STOP and t in self.known:
                    hits.append((t, "code_bare", 0.75))
        return hits

    def distance_km(self, a, b):
        pa, pb = self.known[a], self.known[b]
        return ((pa[0] - pb[0]) * 103) ** 2 + ((pa[1] - pb[1]) * 111) ** 2

    def assign(self, label_lines, tops):
        """label_lines: [(y, text)]; tops: row top y.  Returns per-row (code, method, conf, raw)."""
        hits = []
        for y, text in label_lines:
            for code, method, conf in self.line_hits(text):
                hits.append([y, code, method, conf, text])
        strong = [h[1] for h in hits if h[2] in ("code", "name")]
        if strong:
            lon = sorted(self.known[c][0] for c in strong)[len(strong) // 2]
            lat = sorted(self.known[c][1] for c in strong)[len(strong) // 2]
            def near(c):
                p = self.known[c]
                return ((p[0] - lon) * 103) ** 2 + ((p[1] - lat) * 111) ** 2 < 90 ** 2
            hits = [h for h in hits if h[2] in ("code", "name") or near(h[1])]
        # Merge hits naming the same station within one printed block.
        hits.sort(key=lambda h: h[0])
        rank = {"code": 3, "name": 2, "name_fuzzy": 1, "code_bare": 0}
        merged = []
        for h in hits:
            same = [m for m in merged if m[1] == h[1] and abs(m[0] - h[0]) < 26]
            if same:
                m = same[0]
                m[0] = min(m[0], h[0])
                if (rank[h[2]], h[3]) > (rank[m[2]], m[3]):
                    m[2], m[3] = h[2], h[3]
                m[4] = m[4] if h[4] in m[4] else m[4] + " | " + h[4]
            else:
                merged.append(list(h))
        n, m = len(tops), len(merged)
        best = None
        for delta in range(-6, 34, 2):
            # Monotonic alignment maximising matched rows, then minimising offset error.
            dp = [[(0, 0.0)] * (m + 1) for _ in range(n + 1)]
            for i in range(1, n + 1):
                for k in range(1, m + 1):
                    opts = [dp[i - 1][k], dp[i][k - 1]]
                    d = abs(tops[i - 1] - merged[k - 1][0] - delta)
                    if d <= 16:
                        c, e = dp[i - 1][k - 1]
                        opts.append((c + 1 + 0.2 * rank[merged[k - 1][2]], e - d))
                    dp[i][k] = max(opts)
            if not best or dp[n][m] > best[0]:
                best = (dp[n][m], delta, dp)
        out = [(None, "unmatched", 0.0, "")] * n
        if not best or m == 0:
            return out
        _, delta, dp = best
        i, k = n, m
        while i > 0 and k > 0:
            d = abs(tops[i - 1] - merged[k - 1][0] - delta)
            if d <= 16:
                c, e = dp[i - 1][k - 1]
                if dp[i][k] == (c + 1 + 0.2 * rank[merged[k - 1][2]], e - d):
                    h = merged[k - 1]
                    out[i - 1] = (h[1], h[2], h[3], h[4])
                    i, k = i - 1, k - 1
                    continue
            if dp[i][k] == dp[i - 1][k]:
                i -= 1
            else:
                k -= 1
        return out


def heading(words, top):
    txt = " ".join(w[4] for _, ws in lines_of([w for w in words if yc(w) < top]) for w in ws).upper()
    txt = txt.replace("0", "O")
    direction = None
    if re.search(r"\bDOWN\s*TRAINS?|\bDN\s*TRAINS?|\bDOWN\b", txt) and not re.search(r"\bUP\s*TRAINS?", txt):
        direction = "DN"
    elif re.search(r"\bUP\s*TRAINS?|\bUP\b", txt) and not re.search(r"\bDOWN\b", txt):
        direction = "UP"
    section = None
    m = re.search(r"([A-Z][A-Z .]{2,30}?)\s*-\s*([A-Z][A-Z .]{2,30}?)\s+SYSTEM", txt)
    if m:
        section = f"{m[1].strip().title()} - {m[2].strip().title()}"
    return direction, section


ATTR_PATTERNS = [("days", r"days|operation"), ("from_page", r"from"), ("to_page", r"\bto\b|contd"),
                 ("speed", r"speed|permis"), ("load", r"load"), ("composition", r"rake|composition|coach|formation"),
                 ("traction", r"traction|loco")]


def header_layout(words, mx, first_top):
    """Train-number band, column centres and attribute label lines on a label page."""
    nums = [w for w in words if NUMBERISH.fullmatch(w[4]) and w[0] > mx + 4 and yc(w) < first_top - 4]
    if not nums:
        return None
    bands = [(y, ws) for y, ws in lines_of(nums, 4)]
    bands = [b for b in bands if len(b[1]) >= 2 and sum(bool(NUMBER.fullmatch(w[4])) for w in b[1]) >= 1]
    if not bands:
        return None
    label_words = [w for w in words if mx - 110 < w[0] < mx - 2 and yc(w) < first_top - 4]
    anchor = [y for y, ws in lines_of(label_words) if re.search(r"train|nu.{0,2}ber", " ".join(w[4] for w in ws), re.I)]
    band = min(bands, key=lambda b: abs(b[0] - anchor[0])) if anchor else bands[0]
    attrs = []
    for y, ws in lines_of(label_words):
        text = " ".join(w[4] for w in ws)
        for field, pat in ATTR_PATTERNS:
            if y > band[0] + 4 and re.search(pat, text, re.I):
                attrs.append((field, y))
                break
    return band[0], band[1], attrs


def column_tolerance(centres):
    gaps = [b - a for a, b in zip(centres, centres[1:])]
    return min(18.0, 0.45 * min(gaps)) if gaps else 18.0


def read_columns(words, headers, number_y, attrs, rows, row_map, first_top, mx_limit):
    """Yield column records with header attributes and per-row timings."""
    centres = [xc(h) for h in headers]
    tol = column_tolerance(centres)
    times = [(seconds(w[4]), w) for w in words]
    times = [(s, w) for s, w in times if s is not None and w[0] > mx_limit]
    cols = []
    attr_ys = sorted(y for _, y in attrs)
    for j, h in enumerate(headers):
        c = centres[j]
        near = [w for w in words if abs(xc(w) - c) < tol and number_y + 3 < yc(w) < first_top - 4]
        fields = collections.defaultdict(list)
        for w in sorted(near, key=lambda w: (round(yc(w)), w[0])):
            if not attrs:
                break
            field, y = min(attrs, key=lambda a: abs(a[1] - yc(w)))
            if abs(y - yc(w)) <= 10:
                fields[field].append(w[4])
        fields = {k: " ".join(v) for k, v in fields.items()}
        stop_y = attr_ys[0] - 10 if attr_ys else first_top - 4
        title = " ".join(w[4] for _, ws in lines_of([w for w in near if yc(w) < stop_y]) for w in ws)
        visits = []
        for idx, r in enumerate(rows):
            cell = {}
            for kind in ("a", "d"):
                if r[kind] is None:
                    continue
                y = row_map(r[kind])
                hits = [(s, w) for s, w in times if abs(yc(w) - y) < 4.5 and abs(xc(w) - c) < tol]
                if len(hits) == 1:
                    cell[kind] = hits[0]
                elif len(hits) > 1:
                    cell[kind + "_ambiguous"] = len(hits)
            if cell:
                visits.append((idx, cell))
        cols.append({"number": h[4], "header_box": list(h[:4]), "title": title, "fields": fields, "visits": visits})
    return cols


def extract_pages(pages, matcher):
    """pages: ordered list of dicts (id, part, pdf_page, words). Returns structured spreads."""
    result = {"tables": [], "label_rows": [], "stats": collections.Counter()}
    by_part = collections.defaultdict(list)
    for p in pages:
        by_part[p["part"]].append(p)
    for part, plist in by_part.items():
        prev = None
        for p in plist:
            words = p["words"]
            mx, markers = marker_column(words)
            rows = station_rows(markers) if mx is not None else []
            if rows:
                first_top = min(y for y in (rows[0]["a"], rows[0]["d"]) if y is not None) - 6
                layout = header_layout(words, mx, first_top)
                direction, section = heading(words, first_top)
                # Station labels and kilometre columns
                tops = [min(y for y in (r["a"], r["d"]) if y is not None) for r in rows]
                lbl = [w for w in words if mx - 100 < w[0] and w[2] < mx - 1 and yc(w) > first_top - 12]
                kms = [w for w in words if w[2] < mx - 95 and KM.fullmatch(w[4]) and yc(w) > first_top - 12]
                label_lines = [(y, " ".join(w[4] for w in ws)) for y, ws in lines_of(lbl)]
                assigned = matcher.assign(label_lines, tops)
                labels = []
                for i, r in enumerate(rows):
                    lo = tops[i] - 15
                    hi = tops[i + 1] - 15 if i + 1 < len(rows) else tops[i] + 40
                    kmw = sorted([w for w in kms if lo <= yc(w) < hi], key=lambda w: w[0])
                    code, method, conf, raw = assigned[i]
                    if not raw:
                        raw = " ".join(w[4] for w in lbl if lo <= yc(w) < hi)
                    labels.append({"raw": raw, "code": code, "method": method, "confidence": conf,
                                   "km": kmw[0][4] if kmw else None, "km_inter": kmw[1][4] if len(kmw) > 1 else None})
                spread = {"label_page": p, "rows": rows, "labels": labels, "direction": direction, "section": section,
                          "mx": mx, "first_top": first_top, "layout": layout, "parts": []}
                if layout:
                    number_y, headers, attrs = layout
                    cols = read_columns(words, headers, number_y, attrs, rows, lambda y: y, first_top, mx + 2)
                    spread["parts"].append({"page": p, "cols": cols, "transform": (1.0, 0.0)})
                    result["stats"]["label_pages"] += 1
                else:
                    result["stats"]["label_pages_without_header"] += 1
                result["tables"].append(spread)
                prev = spread
                continue
            n_times = sum(1 for w in words if seconds(w[4]) is not None)
            if prev and prev["layout"] and n_times >= 20 and prev["label_page"]["pdf_page"] == p["pdf_page"] - 1:
                fit = fit_transform(prev["rows"], words)
                if not fit:
                    result["stats"]["continuation_unaligned"] += 1
                    prev = None
                    continue
                s, off, hit, total = fit
                number_y, _, attrs = prev["layout"]
                ny = s * number_y + off
                nums = sorted([w for w in words if NUMBERISH.fullmatch(w[4]) and abs(yc(w) - ny) < 5], key=lambda w: w[0])
                if len(nums) < 1:
                    result["stats"]["continuation_without_header"] += 1
                    prev = None
                    continue
                first_top = s * prev["first_top"] + off
                mapped_attrs = [(f, s * y + off) for f, y in attrs]
                cols = read_columns(words, nums, ny, mapped_attrs, prev["rows"], lambda y: s * y + off, first_top, 0)
                direction, section = heading(words, first_top)
                if direction and prev["direction"] and direction != prev["direction"]:
                    result["stats"]["continuation_direction_conflict"] += 1
                prev["parts"].append({"page": p, "cols": cols, "transform": (s, off), "fit": (hit, total)})
                result["stats"]["continuation_pages"] += 1
                prev = None
                continue
            if n_times >= 20:
                result["stats"]["time_pages_not_parsed"] += 1
            prev = None
    return result
