"""Database QA: repeatable import, no duplicates, corrections without re-extraction.

Works on a private copy of brc.sqlite inside BRC_DATA_DIR; the live database is untouched.
Prints counts only.
"""
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

from paths import DATA, SOURCE

live = DATA / "brc.sqlite"
copy = DATA / "qa-copy.sqlite"
results = {}


def run(*args):
    env = dict(os.environ, BRC_DB=str(copy))
    out = subprocess.run([sys.executable, "-B", str(SOURCE / "import_wtt.py"), *args], env=env, capture_output=True, text=True, timeout=900)
    if out.returncode:
        raise SystemExit("import failed: " + out.stderr[-400:])
    return json.loads(out.stdout)["counts"]


def check(name, ok, detail=None):
    results[name] = {"pass": bool(ok), "detail": detail}


shutil.copyfile(live, copy)
try:
    full1 = run()
    full2 = run()
    check("full re-import is repeatable (identical counts)", full1 == full2, {k: full1[k] for k in ("wtt_columns", "visits", "legs")})
    db = sqlite3.connect(copy)
    dup = db.execute("select count(*) from (select train_no,a,b,start,mask from leg group by 1,2,3,4,5 having count(*)>1)").fetchone()[0]
    check("no duplicate movement legs", dup == 0, dup)
    dup = db.execute("select count(*) - count(distinct id) from visit").fetchone()[0]
    check("no duplicate visits", dup == 0, dup)
    runs = db.execute("select count(*) from import_run").fetchone()[0]
    # Correction: exclude the departure cell that starts one WTT leg, rebuild snapshot only.
    ev = db.execute("select evidence,train_no from leg where source like 'WTT%' and bridged=0 limit 1").fetchone()
    vid = ev[0].split(" ")[1]
    before = db.execute("select count(*) from leg where evidence like ?", (f"WTT {vid} %",)).fetchone()[0]
    for cell in (vid + ":a", vid + ":d"):
        db.execute("insert or replace into correction values(?,?,?,?,datetime('now'))", (cell, "exclude", "1", "QA: exclude one visit"))
    db.commit()
    db.close()
    snap = run("--snapshot-only")
    db = sqlite3.connect(copy)
    after = db.execute("select count(*) from leg where evidence like ?", (f"WTT {vid} %",)).fetchone()[0]
    cells_kept = db.execute("select count(*) from wtt_cell").fetchone()[0]
    check("correction applied by snapshot-only rebuild", before >= 1 and after == 0 and snap["corrections"] == 2,
          {"legs_from_cell_before": before, "after": after})
    check("snapshot-only keeps extracted evidence", cells_kept == full2["timing_cells"], cells_kept)
    check("import runs logged", db.execute("select count(*) from import_run").fetchone()[0] == runs + 1)
    db.close()
finally:
    copy.unlink(missing_ok=True)

passed = sum(r["pass"] for r in results.values())
(DATA / "qa-db.json").write_text(json.dumps(results, indent=1))
print(json.dumps({"passed": passed, "failed": len(results) - passed, "results": results}, indent=1))
sys.exit(0 if passed == len(results) else 1)
