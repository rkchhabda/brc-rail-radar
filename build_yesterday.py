"""Build daily running records for the "Yesterday" section-wise table.

Source: pjay-in/indian-railways-delays on Hugging Face (NTES-derived, CC BY 4.0).
Each daily file holds runs completed that day. A day's movements in the division
are spread over that day's file and the next two, so a date stays provisional
until the file two days later has been read.

Usage:
    python build_yesterday.py [--days 4] [--keep 31] [--cache DIR] [--out docs/actuals]

Writes docs/actuals/<date>.json for each recent date and docs/actuals/index.json.
Only passenger-carrying trains are kept (suburban trains are left out), and only
their halts at division stations plus the halt just before and just after.
"""
import argparse
import datetime as dt
import json
import re
import sys
import urllib.request
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parent
REPO = "pjay-in/indian-railways-delays"
API = f"https://huggingface.co/api/datasets/{REPO}/tree/main/data"
FILE = f"https://huggingface.co/datasets/{REPO}/resolve/main/"
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
SKIP_CATEGORIES = {"SUB"}  # suburban trains are not monitored
COLUMNS = ["train_number", "train_name", "category", "start_date", "status", "seq", "station_code",
           "scheduled_arrival", "scheduled_departure", "actual_arrival", "actual_departure",
           "arrival_reported", "departure_reported", "arrival_delay_min", "departure_delay_min"]


def division_stations():
    """Every station named in a control board path in network-config.js."""
    text = (ROOT / "network-config.js").read_text(encoding="utf-8")
    block = text.split("const boards = [", 1)[1].split("export const MONITORING_GROUPS", 1)[0]
    codes = set()
    for path in re.findall(r"'([A-Z0-9 ]+)'", block):
        codes.update(path.split())
    if len(codes) < 50:
        raise SystemExit(f"Only {len(codes)} board stations found in network-config.js")
    return codes


def get(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "brc-rail-radar"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def available_files():
    """Map date -> repository path of each daily Parquet file."""
    files = {}
    years = json.loads(get(API))
    for y in years:
        if y["type"] != "directory":
            continue
        for item in json.loads(get(f"{API}/{y['path'].split('/', 1)[1]}?recursive=true")):
            m = re.search(r"(\d{4}-\d\d-\d\d)\.parquet$", item["path"])
            if item["type"] == "file" and m:
                files[m.group(1)] = item["path"]
    return files


def fetch(path, cache):
    target = cache / Path(path).name
    if not target.exists() or target.stat().st_size == 0:
        target.write_bytes(get(FILE + path))
    return target


def minutes(ts, day0):
    """Minutes from 00:00 IST of the report date, or None."""
    if ts is None:
        return None
    return round((ts.astimezone(IST) - day0).total_seconds() / 60)


def delay(value, reported):
    if reported is not True or value is None or value != value:
        return None
    return int(round(value))


def read_runs(paths, division):
    """Runs that halt at a division station, keyed by (train number, start date)."""
    runs = {}
    # Only trains that touch a division station in any of the files are converted to Python rows:
    # the full daily files hold every train in India and do not fit in memory as Python objects.
    codes = pa.array(sorted(division), pa.string())
    touching = None
    for path in paths:
        t = pq.read_table(path, columns=["train_number", "station_code"])
        hit = pc.unique(pc.cast(t.filter(pc.is_in(pc.cast(t["station_code"], pa.string()), value_set=codes))["train_number"], pa.string()))
        hit = hit.combine_chunks() if isinstance(hit, pa.ChunkedArray) else hit
        touching = hit if touching is None else pc.unique(pa.concat_arrays([touching, hit]))
    for path in paths:
        table = pq.read_table(path, columns=COLUMNS)
        if touching is not None:
            table = table.filter(pc.is_in(pc.cast(table["train_number"], pa.string()), value_set=touching))
        for row in table.to_pylist():
            if str(row["category"]) in SKIP_CATEGORIES:
                continue
            key = (str(row["train_number"]), str(row["start_date"]))
            run = runs.setdefault(key, {"name": str(row["train_name"] or ""), "cat": str(row["category"] or ""),
                                        "status": str(row["status"] or ""), "stops": {}})
            run["stops"][row["seq"]] = row
    kept = {}
    for key, run in runs.items():
        stops = [run["stops"][s] for s in sorted(run["stops"])]
        inside = [i for i, s in enumerate(stops) if str(s["station_code"]) in division]
        if not inside:
            continue
        lo, hi = max(0, inside[0] - 1), min(len(stops) - 1, inside[-1] + 1)
        kept[key] = {**run, "stops": stops[lo:hi + 1]}
    return kept


def event_time(stop):
    return stop["scheduled_departure"] or stop["scheduled_arrival"]


def report_for(date, runs, division, sources, provisional):
    day0 = dt.datetime.fromisoformat(date).replace(tzinfo=IST)
    out = []
    for (number, start), run in sorted(runs.items()):
        stops = run["stops"]
        on_day = [s for s in stops if str(s["station_code"]) in division and event_time(s)
                  and event_time(s).astimezone(IST).date().isoformat() == date]
        if not on_day:
            continue
        out.append({
            "n": number, "start": start, "name": run["name"], "cat": run["cat"], "status": run["status"],
            # [code, in division, sch arr, sch dep, act arr, act dep, arr delay, dep delay] (minutes from 00:00 IST)
            "stops": [[str(s["station_code"]), int(str(s["station_code"]) in division),
                       minutes(s["scheduled_arrival"], day0), minutes(s["scheduled_departure"], day0),
                       minutes(s["actual_arrival"], day0) if s["arrival_reported"] is True else None,
                       minutes(s["actual_departure"], day0) if s["departure_reported"] is True else None,
                       delay(s["arrival_delay_min"], s["arrival_reported"]),
                       delay(s["departure_delay_min"], s["departure_reported"])] for s in stops],
        })
    return {"meta": {"format": "brc-rail-radar-actuals/1", "date": date, "provisional": provisional,
                     "source": f"https://huggingface.co/datasets/{REPO}", "licence": "CC BY 4.0",
                     "attribution": "pjay-in/indian-railways-delays (NTES-derived)", "files": sources,
                     "built_at": dt.datetime.now(IST).isoformat(timespec="seconds"),
                     "runs": len(out), "excluded_categories": sorted(SKIP_CATEGORIES)},
            "runs": out}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=4, help="recent dates to (re)build")
    ap.add_argument("--keep", type=int, default=31, help="dates to keep in the output folder")
    ap.add_argument("--cache", default=str(ROOT / ".cache" / "pjay"))
    ap.add_argument("--out", default=str(ROOT / "docs" / "actuals"))
    args = ap.parse_args(argv)
    cache, out = Path(args.cache), Path(args.out)
    cache.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    division = division_stations()
    files = available_files()
    if not files:
        raise SystemExit("No daily files found")
    dates = sorted(files)[-args.days:]
    for date in dates:
        d = dt.date.fromisoformat(date)
        wanted = [(d + dt.timedelta(days=k)).isoformat() for k in (0, 1, 2)]
        have = [w for w in wanted if w in files]
        runs = read_runs([fetch(files[w], cache) for w in have], division)
        report = report_for(date, runs, division, have, provisional=len(have) < 3)
        target = out / f"{date}.json"
        if target.exists():
            old = json.loads(target.read_text(encoding="utf-8"))
            same = old.get("runs") == report["runs"] and all(
                old["meta"].get(k) == report["meta"].get(k) for k in ("files", "provisional", "runs"))
            if same:
                print(f"{date}: unchanged")
                continue
        target.write_text(json.dumps(report, separators=(",", ":")), encoding="utf-8")
        print(f"{date}: {report['meta']['runs']} runs from {', '.join(have)}{' (provisional)' if len(have) < 3 else ''}")
    reports = sorted(p.stem for p in out.glob("????-??-??.json"))
    for old in reports[:-args.keep]:
        (out / f"{old}.json").unlink()
    reports = reports[-args.keep:]
    index = []
    for date in reports:
        meta = json.loads((out / f"{date}.json").read_text(encoding="utf-8"))["meta"]
        index.append({"date": date, "provisional": meta["provisional"], "runs": meta["runs"]})
    (out / "index.json").write_text(json.dumps({"format": "brc-rail-radar-actuals-index/1", "dates": index},
                                               separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
