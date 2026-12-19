"""Build exit-distances.json and board-distances.json from TrainRadar track geometry.

    python build_exit_distances.py [OUT] [BOARD_OUT]
        defaults: exit-distances.json, board-distances.json

Run locally against the pinned TrainRadar checkout (BRC_TRAINRADAR, commit pinned in
import_wtt.UPSTREAM_SHA); the daily GitHub job only reads the committed file.
Track geometry: (c) OpenStreetMap contributors, ODbL 1.0, via TrainRadar.

Output:
  inside[code][exit]  km along the track from a division station to ST, GER or GDA,
                      without passing another exit
  outside[code]       [exit, km] for a station beyond an exit, reached from that exit
                      without re-entering the division (nearest exit when several)

board-distances.json (time lost by board, board-loss.js):
  km["A-B"]           km between neighbouring stations on a board path in network-config.js
                      (codes sorted), from the direct mapped route or a shortest path no longer
                      than 1.45 x the straight distance + 4 km
  meta.chainage       [a, b, line] for pairs TrainRadar cannot measure, taken instead from
                      data/station_km.csv (code, line, km): km difference on a line holding both
  meta.unmeasured     neighbouring pairs that could not be measured either way
"""
import csv
import heapq
import json
import math
import os
import re
import sys
from pathlib import Path

from import_wtt import REF_DEFAULT, UPSTREAM_SHA, decode, load_upstream

ROOT = Path(__file__).resolve().parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "exit-distances.json"
BOARD_OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "board-distances.json"
CHAINAGE = ROOT / "data" / "station_km.csv"  # optional; add only from a confirmed, publishable source
UPSTREAM = Path(os.environ.get("BRC_TRAINRADAR", REF_DEFAULT))
EXITS = ("ST", "GER", "GDA")
RADIUS = 400.0  # km: beyond any 3-hour scheduled gap


def board_stations():
    """Every station named in a control board path in network-config.js (as build_yesterday.py)."""
    text = (ROOT / "network-config.js").read_text(encoding="utf-8")
    block = text.split("const boards = [", 1)[1].split("export const MONITORING_GROUPS", 1)[0]
    codes = set()
    for path in re.findall(r"'([A-Z0-9 ]+)'", block):
        codes.update(path.split())
    if len(codes) < 50 or not set(EXITS) <= codes:
        raise SystemExit("Board stations or exits not found in network-config.js")
    return codes


def board_paths():
    """Board paths in network-config.js, each a list of station codes in order."""
    text = (ROOT / "network-config.js").read_text(encoding="utf-8")
    block = text.split("const boards = [", 1)[1].split("export const MONITORING_GROUPS", 1)[0]
    paths = [p.split() for p in re.findall(r"'([A-Z0-9 ]+)'", block) if " " in p]
    if len(paths) < 10:
        raise SystemExit("Board paths not found in network-config.js")
    return paths


def read_chainage(path):
    """{code: {line: km}} from a CSV with columns code, line, km; None when the file is absent."""
    if not path.is_file():
        return None
    rows = {}
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        names = {n.strip().lower(): n for n in reader.fieldnames or []}
        if not {"code", "line", "km"} <= set(names):
            raise SystemExit(f"{path.name}: columns code, line, km are required")
        for n, row in enumerate(reader, start=2):
            code, line = row[names["code"]].strip().upper(), row[names["line"]].strip()
            try:
                km_value = float(row[names["km"]])
            except (TypeError, ValueError):
                raise SystemExit(f"{path.name} line {n}: km is not a number")
            if not code or not line or not math.isfinite(km_value):
                raise SystemExit(f"{path.name} line {n}: code, line and km must be filled in")
            if line in rows.setdefault(code, {}):
                raise SystemExit(f"{path.name} line {n}: {code} appears twice on line {line}")
            rows[code][line] = km_value
    return rows


def chainage_km(rows, a, b):
    """(km, line) for two stations on a common line, or (None, reason)."""
    common = sorted(set(rows.get(a, {})) & set(rows.get(b, {})))
    if not common:
        return None, "no common line"
    values = {line: round(abs(rows[a][line] - rows[b][line]), 2) for line in common}
    if len(set(values.values())) > 1:
        return None, "lines disagree: " + ", ".join(f"{line} {v}" for line, v in values.items())
    return values[common[0]], common[0]


def neighbour_km(g, stations, a, b):
    """Track km between neighbouring board stations, or None when it cannot be measured."""
    if a not in stations or b not in stations:
        return None
    if b in g.get(a, {}):
        return g[a][b]
    limit = 1.45 * km(stations[a], stations[b]) + 4
    dist, heap = {a: 0.0}, [(0.0, a)]
    while heap:
        d, u = heapq.heappop(heap)
        if u == b:
            return d
        if d > dist.get(u, math.inf) or d > limit:
            continue
        for v, w in g.get(u, {}).items():
            if d + w < dist.get(v, math.inf) and d + w <= limit:
                dist[v] = d + w
                heapq.heappush(heap, (d + w, v))
    return None


def km(p, q):
    lat = math.radians((p[1] + q[1]) / 2)
    return math.hypot((p[0] - q[0]) * 111.32 * math.cos(lat), (p[1] - q[1]) * 110.57)


def graph(stations, rails):
    """Station graph over TrainRadar's mapped routes; provisional geometry (flag 32) is left out."""
    lines = {}
    g = {}
    for key, seq in rails["routes"].items():
        a, b = key.split("-", 1)
        if a not in stations or b not in stations or any(rails["flags"][abs(n) - 1] & 32 for n in seq):
            continue
        length = 0.0
        for n in seq:
            pts = lines.get(abs(n)) or lines.setdefault(abs(n), decode(rails["lines"][abs(n) - 1]))
            length += sum(km(p, q) for p, q in zip(pts, pts[1:]))
        g.setdefault(a, {})[b] = g.setdefault(b, {})[a] = length
    return g


def dijkstra(g, source, blocked):
    dist, heap = {source: 0.0}, [(0.0, source)]
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist.get(u, math.inf) or d > RADIUS:
            continue
        if u != source and u in blocked:
            continue  # reached, but not passed through
        for v, w in g.get(u, {}).items():
            if d + w < dist.get(v, math.inf):
                dist[v] = d + w
                heapq.heappush(heap, (d + w, v))
    return dist


def main():
    rev, network, rails = load_upstream(UPSTREAM)
    stations = network["stations"]
    boards = board_stations()
    division = boards | {c for c, s in stations.items() if len(s) > 4 and s[4] == "BRC"}
    g = graph(stations, rails)
    inside, outside = {}, {}
    for x in EXITS:
        for code, d in dijkstra(g, x, set(EXITS) - {x}).items():
            if code in boards:
                inside.setdefault(code, {})[x] = round(d, 1)
        for code, d in dijkstra(g, x, division - {x}).items():
            if code not in division and (code not in outside or d < outside[code][1]):
                outside[code] = [x, round(d, 1)]
    missing = sorted(boards - set(inside))
    data = {
        "meta": {"format": "brc-rail-radar-exit-distances/1", "exits": list(EXITS), "upstream": rev,
                 "radius_km": RADIUS, "boards_without_track": missing,
                 "licence": "Track geometry (c) OpenStreetMap contributors, ODbL 1.0, via TrainRadar"},
        "inside": {c: dict(sorted(inside[c].items())) for c in sorted(inside)},
        "outside": {c: outside[c] for c in sorted(outside)},
    }
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{OUT.name}: {len(inside)} division stations, {len(outside)} outside stations, "
          f"TrainRadar {rev[:10]}; board stations without track: {', '.join(missing) or 'none'}")
    pairs, unmeasured, chainage, conflicts = {}, [], [], []
    rows = read_chainage(CHAINAGE)
    for path in board_paths():
        for a, b in zip(path, path[1:]):
            key = "-".join(sorted([a, b]))
            if key in pairs or [a, b] in unmeasured:
                continue
            d = neighbour_km(g, stations, a, b)
            if d is not None:
                pairs[key] = round(d, 2)
                continue
            value, line = chainage_km(rows, a, b) if rows else (None, None)
            if value is not None and value > 0:
                pairs[key] = value
                chainage.append([a, b, line])
            else:
                unmeasured.append([a, b])
                if rows and line:
                    conflicts.append([a, b, line])
    board = {
        "meta": {"format": "brc-rail-radar-board-distances/1", "upstream": rev,
                 "chainage_source": "data/station_km.csv" if rows else None, "chainage": chainage,
                 "unmeasured": unmeasured, "chainage_not_used": conflicts,
                 "licence": "Track geometry (c) OpenStreetMap contributors, ODbL 1.0, via TrainRadar"},
        "km": dict(sorted(pairs.items())),
    }
    BOARD_OUT.write_text(json.dumps(board, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{BOARD_OUT.name}: {len(pairs)} neighbouring pairs ({len(chainage)} from chainage"
          f"{'' if rows else ', no data/station_km.csv'}); unmeasured: "
          f"{', '.join(a + '-' + b for a, b in unmeasured) or 'none'}")


if __name__ == "__main__":
    assert UPSTREAM_SHA
    main()
