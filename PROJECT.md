# BRC Rail Radar

A local, read-only visualisation of scheduled train movements for Vadodara Division. It is supplementary to the control office and never a control tool. It gives no movement authority, block occupancy, signal state, route setting or speed advice.

## Current state (Milestones 1A–1C)

- **Application:** http://127.0.0.1:8765/ shows a geographical map and a schematic Control Office mode. Trains animate continuously from the provisional WTT No. 99 timetable, with labelled TrainRadar fallback. The persistent banner reads *WTT SCHEDULE SIMULATION · PROVISIONAL DATA — NOT FOR TRAIN CONTROL*. Launch with `START_APP.bat`.
- **Data:** `import_wtt.py` and `wtt_extract.py` read both WTT PDFs into a private SQLite database in `%LOCALAPPDATA%\BRC-Rail-Radar` (outside Git). Track geometry and station positions come from a pinned local TrainRadar checkout in `%LOCALAPPDATA%\BRC-Rail-Radar-ref\trainradar`. Every record keeps its source. Corrections are applied without re-extraction.
- **Coverage:** Surat–Bharuch–Vadodara, Vadodara–Anand–Ahmedabad and Vadodara–Godhra, plus connected branch links. 97 stations and 580 trains are mapped. See MILESTONE_1B_REPORT.md and DATA_GAPS.md.
- **1A synthetic wall** is kept at `/demo` for reference.

## Layout

| File | Role |
|---|---|
| `wtt_extract.py` | Spread-aware WTT grid extraction (labels, A/D rows, continuation pages, headers, days) |
| `import_wtt.py` | Import pipeline, reconciliation with TrainRadar, legs, gaps, snapshot. Supports `--snapshot-only`. |
| `serve.py` | Loopback-only backend: static app and read-only API |
| `app.html`, `app.css`, `app.js` | Frontend: map modes, panels, controls |
| `sim.js` | Movement engine (pure functions) |
| `sim.test.mjs`, `app_qa.py`, `db_qa.py` | Unit, browser acceptance and database tests |
| `START_APP.*`, `STOP_APP.ps1`, `Start-Radar.ps1`, `Stop-Radar.ps1` | Local launch and stop |
| `audit.py`, `anchors.py`, `verify_anchors.ps1`, `browser_qa.py`, `index.html`, `app.mjs`, `motion.mjs`, `style.css`, `test.mjs` | Milestone 1A audit and synthetic demo |

## Next

Departmental review of the provisional data (DATA_GAPS.md "Review priorities"), extraction of the remaining table layouts, structured facility and allowance tables, versioned snapshots with rollback, and then the operational trial items from the brief (kiosk supervision, heartbeat monitor, 72-hour soak). ICMS integration remains Phase 2.
