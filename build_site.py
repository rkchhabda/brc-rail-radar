"""Build the public static site (GitHub Pages) from open data only.

    python build_site.py [OUT_DIR]        default: docs/

The site uses the TrainRadar public timetable (pjay-in archive, CC BY 4.0) and
OpenStreetMap track geometry (ODbL) for the Vadodara Division area. It reads no
WTT PDF and no local database, so nothing derived from the Working Time Table can
reach the public site. The movement legs follow the same rules as the WTT build:
only between consecutive TrainRadar timing points, only over connected track.
"""
import collections
import datetime as dt
import json
import os
import re
import shutil
import sys
from pathlib import Path

from import_wtt import (BBOX, REF_DEFAULT, TR_CATEGORY, UPSTREAM_SHA, Geometry, basemap, corridor, load_upstream,
                        station_corridor)

ROOT = Path(__file__).resolve().parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "docs"
UPSTREAM = Path(os.environ.get("BRC_TRAINRADAR", REF_DEFAULT))
FILES = ["app.css", "app.js", "sim.js", "live.js"]
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "connect-src 'self' https://lokox.devh.in; img-src data:; base-uri 'none'; form-action 'none'")


def build():
    rev, network, rails = load_upstream(UPSTREAM)
    stations, services = network["stations"], {s[0]: s for s in network["trains"]}
    geo = Geometry(stations, rails)
    inside = {c for c, v in stations.items() if BBOX[0] < v[0] < BBOX[2] and BBOX[1] < v[1] < BBOX[3]}
    division = {c for c in inside if len(stations[c]) > 4 and stations[c][4] == "BRC"}
    legs, skipped = [], collections.Counter()
    for num, svc in services.items():
        stops = svc[4]
        for u, v in zip(stops, stops[1:]):
            if u[0] not in division or v[0] not in division:
                continue
            if u[2] is None or v[1] is None:
                skipped["missing_time"] += 1
                continue
            start, end = u[2] * 60, v[1] * 60
            if not (0 < end - start <= 4 * 3600):
                skipped["bad_running_time"] += 1
                continue
            key = geo.route(u[0], v[0])
            if not key:
                skipped["no_connected_track"] += 1
                continue
            kmh = geo.paths[key]["km"] / ((end - start) / 3600)
            if kmh > 180:
                skipped["implausible_speed"] += 1
                continue
            dwell = max(0, (v[2] - v[1]) * 60) if v[2] is not None else 0
            legs.append([num, u[0], v[0], start, end, min(dwell, 3600), svc[3], 1, key, corridor(stations, u[0], v[0]),
                         "TrainRadar calendar (origin day)", f"TrainRadar {rev[:10]} public timetable",
                         "halt" if dwell else "stop", "TR"])
    used = sorted({c for l in legs for c in (l[1], l[2])})
    used_set = set(used)
    trains = {}
    for num in sorted({l[0] for l in legs}):
        svc = services[num]
        trains[num] = {
            "name": svc[1], "category": TR_CATEGORY.get(svc[2], svc[2]), "category_source": "TrainRadar", "wtt": False,
            "tr_days": {c: (d if d is not None else a) // 1440 for c, a, d, *_ in svc[4]
                        if c in used_set and (d if d is not None else a) is not None},
            "origin": svc[4][0][0],
        }
    keys = {l[8] for l in legs}
    lines, land = basemap(rails, UPSTREAM / "public/data/land.geojson")
    ist = dt.timezone(dt.timedelta(hours=5, minutes=30))
    snap = {
        "meta": {"format": "brc-rail-radar-snapshot/1", "mode": "open",
                 "built_at": dt.datetime.now(ist).isoformat(timespec="seconds"),
                 "edition": "Public open data (TrainRadar timetable) · Vadodara Division area",
                 "upstream": rev, "bbox": BBOX, "legend": ["Public timetable (TrainRadar)"],
                 "counts": {"trains": len(trains), "stations": len(used), "legs": len(legs), "sections": len(keys),
                            "skipped": dict(skipped)},
                 "licences": {"timetable": "TrainRadar, derived from the pjay-in archive, CC BY 4.0",
                              "geometry": "© OpenStreetMap contributors, ODbL 1.0, via TrainRadar",
                              "land": "Natural Earth (public domain)"}},
        "stations": {c: [round(stations[c][0], 5), round(stations[c][1], 5), stations[c][2], 0, station_corridor(stations, c)]
                     for c in used},
        "paths": {k: geo.paths[k]["pts"] for k in sorted(keys)},
        "legs": legs,
        "trains": trains,
        "facilities": {},
        "basemap": {"rails": lines, "land": land},
    }
    return snap


def main():
    snap = build()
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for f in FILES:
        shutil.copy2(ROOT / f, OUT / f)
    html = (ROOT / "app.html").read_text(encoding="utf8")
    html = html.replace('<html lang="en">', '<html lang="en" data-site="static">', 1)
    html = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="{CSP}">\n'
                        '<meta name="referrer" content="no-referrer">', 1)
    html = re.sub(r"<title>.*?</title>", "<title>BRC Rail Radar · open-data timetable simulation</title>", html, count=1)
    assert 'data-site="static"' in html
    (OUT / "index.html").write_text(html, encoding="utf8")
    (OUT / "snapshot.json").write_text(json.dumps(snap, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
    (OUT / ".nojekyll").write_text("")
    (OUT / "DATA-LICENCE.txt").write_text(
        "snapshot.json is a derived database built by build_site.py from TrainRadar public data\n"
        f"(github.com/CodeSarthak/trainradar, commit {UPSTREAM_SHA}).\n\n"
        "Track geometry and station positions: (c) OpenStreetMap contributors, via TrainRadar.\n"
        "  This derived database is made available under the Open Database License (ODbL 1.0):\n"
        "  https://opendatacommons.org/licenses/odbl/1-0/ . Source: https://www.openstreetmap.org/copyright\n"
        "Timings: TrainRadar public timetable, derived from the pjay-in archive\n"
        "  (huggingface.co/datasets/pjay-in/indian-railways-delays), CC BY 4.0.\n"
        "Land outline: Natural Earth (public domain).\n\n"
        "It contains no data from any Indian Railways Working Time Table. It is not an official\n"
        "timetable and must not be used for train control.\n", encoding="utf8")
    c = snap["meta"]["counts"]
    print(f"{OUT}: {c['trains']} trains · {c['stations']} stations · {c['legs']} legs · {c['sections']} sections · "
          f"skipped {c['skipped']} · {(OUT / 'snapshot.json').stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
