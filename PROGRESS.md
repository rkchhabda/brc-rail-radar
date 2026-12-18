# Progress

## 18 Dec 2026: Advanced dashboard upgrade

- Replaced corridor-exclusive schematic rendering with topology-derived station/edge layout.
- Added main-line, branch-line and monitoring-group section selection.
- Added collapsible sidebar and collapsible running-status dashboard.
- Added management KPIs, punctuality buckets and live report coverage.
- Added train colour modes and live-data manager adapter while retaining manual Loko requests.
- Rebuilt `BRCRailRadar.exe`; browser verification loaded 97 stations and 7305 legs.

## 18 Dec 2026: Milestones 1B and 1C executed together

- User decision: proceed with the usable WTT and TrainRadar information. Missing or unverified data must not block the preview. Fabrication is not allowed.
- WTT extraction v2: label/continuation page spreads, station matching with position-conflict detection, header attributes, running days (local-day convention evidenced from data), allowance rows separated. Result: 332 pages, 512 trains, 12,910 timing cells, 97 stations.
- Repeatable SQLite import with a corrections table and a fast `--snapshot-only` rebuild.
- New application: geographical and schematic modes, IST clock, smooth movement, halts and passes, midnight rollover, running days, search, train and station panels, section filters, WTT-only toggle, pause, replay at 1/5/10/30×, full screen, health line.
- Verification: 9 + 7 Node tests, the 1A browser regression, 22/22 browser acceptance checks and 6/6 database checks pass. Screenshots are in the private data directory.
- Launch: `START_APP.bat` (double-click). Stop: `STOP_APP.ps1`.
- The superseded 1B draft (`build_preview.py`, `extract_wtt.py`, `preview.html`, `network.*`, `preview_qa.py`) was moved out of the repository to `%LOCALAPPDATA%\BRC-Rail-Radar\superseded-1b-draft\`.

- Added click-to-check live reports (Loko, unofficial) in the train panel. Tests: live 7/7 and browser 27/27. One real check succeeded.
- Packaged as one Windows program, `release\BRCRailRadar.exe` (13.1 MB, outside Git), built by `build_exe.ps1` from `desktop.py` and the app files. It has a menu, an app window, a full-screen wall display and a per-user Windows screen saver (install, restore and preview), and loads extra railway data files (`brc-rail-radar-snapshot/1`, README §3).
- Exe checks (from a clean data folder): browser checks 28/28 pass. Good data files load and bad ones are rejected. The screen-saver commands `/s` and `/p` work, and `/s` closes on mouse input. Install and remove on a test registry key restore the previous settings. The app window closes cleanly.
- README.md now covers the exe. The roadmap for other railway data and later phases is in PLAN.md.

Open items: DATA_GAPS.md. Still pending from 1A: edition currency, the 18 printed-page anchors, the 663 sampled cells and the No. 98 allowance reference.

## Earlier

1A: synthetic pilot and source-audit tooling (MILESTONE_1A_REPORT.md).
