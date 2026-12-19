"""Build exit-distances.json: track distances used to estimate division-exit delays.

    python build_exit_distances.py [OUT]          default: exit-distances.json

Run locally against the pinned TrainRadar checkout (BRC_TRAINRADAR, commit pinned in
import_wtt.UPSTREAM_SHA); the daily GitHub job only reads the committed file.
Track geometry: (c) OpenStreetMap contributors, ODbL 1.0, via TrainRadar.

Output:
  inside[code][exit]  km along the track from a division station to ST, GER or GDA,
                      without passing another exit
  outside[code]       [exit, km] for a station beyond an exit, reached from that exit
                      without re-entering the division (nearest exit when several)
"""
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


if __name__ == "__main__":
    assert UPSTREAM_SHA
    main()
