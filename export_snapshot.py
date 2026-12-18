"""Write the current snapshot from brc.sqlite to a JSON data file.

Used by build_exe.ps1 (built-in data) and to hand updated data to other PCs:
    python export_snapshot.py OUT.json
then on the target PC: BRCRailRadar.exe --load-data OUT.json --replace (or the menu).
"""
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from paths import DATA

out = Path(sys.argv[1])
with closing(sqlite3.connect((DATA / "brc.sqlite").as_uri() + "?mode=ro", uri=True)) as db:
    payload = db.execute("select payload from snapshot where id=1").fetchone()[0]
snap = json.loads(payload)
snap.setdefault("meta", {})["format"] = "brc-rail-radar-snapshot/1"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(snap, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
print(f"{out} · {len(snap['legs'])} legs · {len(snap['stations'])} stations · {out.stat().st_size / 1e6:.1f} MB")
