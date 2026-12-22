"""Build the public open-data GitHub Pages site without private WTT data."""
import collections
import datetime as dt
import json
import os
import shutil
import sys
from pathlib import Path

from import_wtt import BBOX, TR_CATEGORY, UPSTREAM_SHA, Geometry, basemap, corridor, load_upstream, station_corridor

ROOT = Path(__file__).resolve().parent
OUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "docs"
UPSTREAM = Path(os.environ.get("BRC_TRAINRADAR", ROOT.parent / "public-trainradar"))
FILES = ("app.css", "app.js", "sim.js", "live.js", "live-manager.js", "network-config.js", "yesterday.js", "board-loss.js", "daily-report.js", "trend.js", "pf-chart.js", "station.js", "live-monitor.js", "ntes-live.js", "delay-trail.js", "live-day.js", "allowances.js", "nlt.js", "allowances.json", "exit-distances.json", "board-distances.json")
KEEP = ("actuals", "sm")  # actuals: published daily by build_yesterday.py; sm: Station Master app. Kept across site rebuilds

# Stations TrainRadar files under other divisions that the map still needs (see build_public_snapshot).
BOUNDARY_STATIONS = {"ST", "KBRV", "BJD", "GER",          # ST and GER: ST and GER board boundaries
                     "ABRV", "ARPR", "KADA", "JOBT", "DAKD", "TDRD"}  # MTSI–TDRD: east end of the GDA board
OUTSIDE = {"VTA", "MAN", "ADI"}                     # beyond GER, towards Ahmedabad: display only
SPLIT_AT = "GER"


def build_public_snapshot():
    rev, network, rails = load_upstream(UPSTREAM)
    stations, services = network["stations"], {s[0]: s for s in network["trains"]}
    geo = Geometry(stations, rails)
    inside = {c for c, v in stations.items() if BBOX[0] < v[0] < BBOX[2] and BBOX[1] < v[1] < BBOX[3]}
    division = {c for c in inside if len(stations[c]) > 4 and stations[c][4] == "BRC"}
    # Main line to the board boundaries (ST south, GER north), plus Ahmedabad beyond GER for context only:
    # legs touching OUTSIDE are drawn but never counted (meta.outside).
    division |= {c for c in BOUNDARY_STATIONS | OUTSIDE if c in stations}
    legs, skipped = [], collections.Counter()

    def add(num, svc, a, b, start, end, dwell, kind):
        key = geo.route(a, b)
        if not key:
            skipped["no_connected_track"] += 1
            return False
        kmh = geo.paths[key]["km"] / ((end - start) / 3600)
        if kmh > 180:
            skipped["implausible_speed"] += 1
            return False
        legs.append([num, a, b, start, end, min(dwell, 3600), svc[3], 1, key,
                     corridor(stations, a, b), "Public TrainRadar calendar",
                     f"Public TrainRadar {rev[:10]}", kind, "TR"])
        return True

    for num, svc in services.items():
        stops = svc[4]
        for u, v in zip(stops, stops[1:]):
            if u[0] not in division or v[0] not in division:
                continue
            if u[2] is None or v[1] is None:
                skipped["missing_time"] += 1
                continue
            start, end = u[2] * 60, v[1] * 60
            if not (0 < end - start <= 14400):
                skipped["bad_running_time"] += 1
                continue
            dwell = max(0, (v[2] - v[1]) * 60) if v[2] is not None else 0
            kind = "halt" if dwell else "stop"
            # A non-stop leg across the GER boundary is split there by track km, so the part
            # inside the division is counted on the GER board and the rest is display only.
            if (u[0] in OUTSIDE) != (v[0] in OUTSIDE) and SPLIT_AT not in (u[0], v[0]):
                k1, k2 = geo.route(u[0], SPLIT_AT), geo.route(SPLIT_AT, v[0])
                if k1 and k2:
                    km1, km2 = geo.paths[k1]["km"], geo.paths[k2]["km"]
                    mid = start + round((end - start) * km1 / (km1 + km2))
                    if start < mid < end and add(num, svc, u[0], SPLIT_AT, start, mid, 0, "pass"):
                        add(num, svc, SPLIT_AT, v[0], mid, end, dwell, kind)
                        skipped["split_at_" + SPLIT_AT] += 1
                        continue
            add(num, svc, u[0], v[0], start, end, dwell, kind)
    used = sorted({c for l in legs for c in (l[1], l[2])})
    used_set = set(used)
    trains = {}
    for num in sorted({l[0] for l in legs}):
        svc = services[num]
        trains[num] = {"name": svc[1], "category": TR_CATEGORY.get(svc[2], svc[2]),
                       "category_source": "TrainRadar", "wtt": False,
                       "tr_days": {c: (d if d is not None else a) // 1440 for c, a, d, *_ in svc[4]
                                   if c in used_set and (d if d is not None else a) is not None},
                       "origin": svc[4][0][0]}
    keys = {l[8] for l in legs}
    lines, land = basemap(rails, UPSTREAM / "public/data/land.geojson")
    return {"meta": {"format": "brc-rail-radar-snapshot/1", "mode": "open",
                     "built_at": dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))).isoformat(timespec="seconds"),
                     "edition": "Public open timetable · Vadodara Division",
                     "outside": sorted(OUTSIDE & set(used)),
                     "upstream": rev,
                     "counts": {"trains": len(trains), "stations": len(used), "legs": len(legs),
                                "sections": len(keys), "skipped": dict(skipped)},
                     "licences": {"timetable": "TrainRadar derived from pjay-in, CC BY 4.0",
                                  "geometry": "OpenStreetMap contributors, ODbL 1.0 via TrainRadar",
                                  "land": "Natural Earth public domain"}},
            "stations": {c: [round(stations[c][0], 5), round(stations[c][1], 5), stations[c][2], 0,
                             station_corridor(stations, c)] for c in used},
            "paths": {k: geo.paths[k]["pts"] for k in sorted(keys)},
            "legs": legs, "trains": trains, "facilities": {},
            "basemap": {"rails": lines, "land": land}}

def main():
    snap = build_public_snapshot()
    OUT.mkdir(parents=True, exist_ok=True)
    for item in OUT.iterdir():
        if item.name in KEEP:
            continue
        shutil.rmtree(item) if item.is_dir() else item.unlink()
    html = (ROOT / "app.html").read_text(encoding="utf-8")
    html = html.replace('<html lang="en">', '<html lang="en" data-site="static">', 1)
    html = html.replace("BRC Rail Radar · Vadodara Division", "BRC Rail Radar · Public Train Movement Dashboard", 1)
    version = snap["meta"]["built_at"].replace(":", "").replace("+", "_")
    html = html.replace("./app.css", f"./app.css?v={version}")
    html = html.replace("./app.js", f"./app.js?v={version}")
    (OUT / "index.html").write_text(html, encoding="utf-8")
    (OUT / "snapshot.json").write_text(json.dumps(snap, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    for name in FILES:
        shutil.copy2(ROOT / name, OUT / name)
    (OUT / "DATA-LICENCE.txt").write_text(
        "Timetable and railway geometry sources: TrainRadar public archive, CC BY 4.0 / ODbL where applicable.\n"
        "Geometry: (c) OpenStreetMap contributors. Land: Natural Earth public domain.\n"
        "Daily running records (docs/actuals): pjay-in/indian-railways-delays, NTES-derived, CC BY 4.0.\n"
        "Division-exit distances (exit-distances.json): track lengths derived from (c) OpenStreetMap contributors,\n"
        "  via TrainRadar commit 738838a53ce0d51097eedadad920371e9ac9e96f (build_exit_distances.py).\n"
        "Board distances (board-distances.json): km between neighbouring board stations, derived from\n"
        "  (c) OpenStreetMap contributors via the same TrainRadar commit (build_exit_distances.py).\n"
        "  These derived databases are available under the Open Database License (ODbL 1.0):\n"
        "  https://opendatacommons.org/licenses/odbl/1-0/ . Source: https://www.openstreetmap.org/copyright\n"
        "This snapshot contains no Working Time Table or private railway data.\n", encoding="utf-8")
    (OUT / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Public snapshot: {snap['meta']['counts']['trains']} trains · "
          f"{snap['meta']['counts']['stations']} stations · {len(snap['legs'])} legs")

if __name__ == "__main__":
    main()
