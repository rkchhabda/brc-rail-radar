"""Build the public open-data GitHub Pages site from the pinned TrainRadar snapshot.

This builder deliberately reads no WTT PDF and no private SQLite database.
It packages the public snapshot and source application modules into docs/.
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "docs"
FILES = ("app.css", "app.js", "sim.js", "live.js", "live-manager.js", "network-config.js")

def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    snapshot = ROOT.parent / "release" / "BRC-data-snapshot.json"
    if not snapshot.is_file():
        raise SystemExit("No public snapshot found; run with an exported open snapshot")
    public_snapshot = snapshot.read_text(encoding="utf-8")
    import json
    parsed = json.loads(public_snapshot)
    if parsed.get("meta", {}).get("mode") != "open":
        raise SystemExit("Refused to publish: release snapshot is not marked open-data. No private WTT content was copied.")
    html = (ROOT / "app.html").read_text(encoding="utf-8")
    html = html.replace('<html lang="en">', '<html lang="en" data-site="static">', 1)
    html = html.replace('<title>BRC Rail Radar · Vadodara Division</title>',
                        '<title>BRC Rail Radar · open-data timetable simulation</title>', 1)
    (OUT / "index.html").write_text(html, encoding="utf-8")
    (OUT / "snapshot.json").write_text(public_snapshot, encoding="utf-8")
    for name in FILES:
        shutil.copy2(ROOT / name, OUT / name)
    (OUT / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Built public site at {OUT}")

if __name__ == "__main__":
    main()
