# Milestone 1C: Running application and verification

## Outcome

The application runs locally at **http://127.0.0.1:8765/**. It shows continuous scheduled train movement for Vadodara Division on a geographical railway map, with a schematic Control Office mode beside it. Movement uses the provisional WTT No. 99 timings from Milestone 1B, with clearly marked TrainRadar fallback where the WTT gave nothing usable. A persistent banner reads **WTT SCHEDULE SIMULATION · PROVISIONAL DATA — NOT FOR TRAIN CONTROL**.

Start: double-click `START_APP.bat`, or run `.\START_APP.ps1`. Stop: `.\STOP_APP.ps1`. Rebuild data: `.\START_APP.ps1 -Rebuild`.

## Features delivered

| Requirement | Implementation |
|---|---|
| Geographical map like TrainRadar | Equirectangular projection; Natural Earth land; TrainRadar/OSM railway network as background; mapped track for served links. Pan, wheel zoom, zoom buttons, Fit. |
| Schematic map for Control Office | Straight ST–BRC–ADI and BRC–GDA spines. Stations placed by projection onto each spine. Separate direction lanes. No lines drawn across spines. |
| Continuous movement | Interpolated along mapped track at about 30 frames/s between consecutive timing points, to the second. Stationary during the printed halt. |
| Current IST and date | Header clock (Asia/Kolkata). Separate simulated-time readout for replay. |
| Train numbers, direction, halts, passes | 16 px bold numbers in category-coloured labels; arrow at the true position showing direction of travel; white outline while halted; passes listed in the train and station panels. |
| Midnight rollover, running days | Weekday masks applied to the day of each leg's first printed time. Legs past midnight test the previous day's mask. |
| Multiple simultaneous trains | One marker per train (WTT preferred over fallback). Labels pushed apart, with leader lines, when crowded. |
| Category colours | WTT header type first (Superfast, Mail/Express, MEMU, Duronto, …), otherwise the TrainRadar category. Legend on the map. |
| Selection and route highlight | Click a marker or search: panel shows status, direction, running days, evidence (PDF/page/column/rows), load and speed text, and a timing-point table. The route is highlighted. |
| Station panel | Click or search a station: coordinates and source, WTT row count, next-2-hours board (arrival/departure/pass, with fallback marked) and unreviewed WTT reference lines. |
| Section filters | All; Surat–Bharuch–Vadodara; Vadodara–Anand–Ahmedabad; Vadodara–Godhra; Branch lines. A "show TrainRadar fallback" toggle gives a WTT-only view. |
| Active count | "N active scheduled trains", split into WTT and fallback |
| Pause / replay / speeds | Pause/Resume, Current IST, replay from any IST date-time, 1×/5×/10×/30× |
| Full screen | Button (Fullscreen API) |
| Health | Footer shows snapshot build time and backend status, polled every 2 s; warns if rendering stalls or the backend becomes unreachable. The last loaded schedule keeps running. |

Backend: `serve.py` (Python standard library), bound to 127.0.0.1:8765 only. Host header is checked and a strict Content-Security-Policy is set. Read-only routes: `/api/snapshot`, `/api/health`, `/api/gaps`. The 1A synthetic wall remains at `/demo`.

Activity on 18 Dec 2026 (simulated over 24 h at 10-minute steps): average **20.8** active scheduled trains (17.2 on WTT timings), peak 34. At the final launch check (18 Dec 2026, 08:34:50 IST): **23 active scheduled trains** (20 on WTT timings, 3 TrainRadar fallback), 97 stations and 239 drawn links, no script errors. Screenshot `00-final-launch.png`.

## Automated verification

All suites were run against the live server on 18 Dec 2026.

| Suite | Passed | Failed |
|---|---|---|
| `node --test sim.test.mjs`: movement engine (interpolation in seconds, halts, midnight rollover, running days incl. day-2 legs, WTT preference, direction along path, station board, empty calendar) | 9 | 0 |
| `node --test test.mjs`: 1A synthetic regression | 7 | 0 |
| `browser_qa.py`: 1A wall/operator regression | 1 (composite) | 0 |
| `app_qa.py`: application acceptance, Chromium 1920×1080 | 22 | 0 |
| `db_qa.py`: import repeatability, duplicates, corrections | 6 | 0 |

`app_qa.py` checks: launch without script errors; banner; map visible (land, network, track); stations displayed; markers displayed; count and IST clock; **positions change over 6 s at 1× current time**; train selection (panel, timeline, highlight); station search, board and map click; train search; pause/resume; replay with 1/5/10/30×; midnight rollover (23:59 → 19 Dec with trains on both sides); all section filters; WTT-only toggle; schematic mode; zoom/fit; full screen; **no request left the loopback origin**; a damaged snapshot (a third of paths removed, metadata removed, unknown station, malformed leg) renders without errors; a missing snapshot shows a clear message without crashing.

One issue was found and fixed during testing. On one run the pause check failed because it sampled positions in the same frame as the click. The check now waits 300 ms, and it passed 22/22 on two consecutive runs.

The launcher was tested via `START_APP.bat` (fresh start and already-running), with the listener confirmed on `127.0.0.1` only.

Screenshots (private, not in Git): `%LOCALAPPDATA%\BRC-Rail-Radar\qa\`: `01-geographical-live`, `02-train-selected`, `03-station-board`, `04-replay`, `05-after-midnight`, `06-schematic` and `07-fullscreen` (`.png`). Results: `qa-app.json`, `..\qa-db.json`.

## Deviations and limits

- The UI is plain ES modules and SVG served by Python, not React/TypeScript and MapLibre as in the brief. Reasons: no build step, no npm dependencies and no external tiles at run time. The movement engine (`sim.js`) is separate and tested, so a React shell can adopt it later.
- No production build, kiosk supervision, external heartbeat monitor or 72-hour soak has been done. These belong to the operational trial.
- Unparsed WTT layouts and the missing calendars (DATA_GAPS.md) limit coverage. On the main line the picture is fuller than elsewhere, but it is not a complete divisional view.
- Not commissioned for operational use. No ICMS connection. Nothing published.

## Addendum: click-to-check live reports (18 Dec 2026)

At the user's request, the train panel now has **Check live report**. It is built on the same source TrainRadar uses: Loko (`https://lokox.devh.in/api/v1/train/live/status`, provider Where Is My Train).

- **Request discipline** (Loko terms: person-initiated only; no polling, scraping or server-side automation; 4 requests/s). One POST per click, sent directly from the browser. Credentials are omitted and no referrer is sent. Results are cached for 60 s and clicks are spaced at least 3 s apart. There are no timers and the backend never calls Loko. The CSP allows only `connect-src 'self' https://lokox.devh.in`.
- **Run date:** suggested from TrainRadar's day offset at the station in view. It can be moved with ◀ ▶. Reports for a different run date or train are rejected.
- **Display:** last update time and age (marked OLD after 30 min), reported station, latest observed event and its delay, and a table of scheduled versus reported times. ETA rows are shown as *est*, never as observed. A yellow diamond marks the last reported station. Scheduled markers are **not** moved or adjusted, and report data is never written to the database.
- **Labelling:** "unofficial", crowd-sourced. Credit is shown in the map footer.
- **Tests:** `live.test.mjs` passes 7/7. `app_qa.py` now passes 27/27. Loko is mocked in the browser tests so automated runs never call the real service. The checks cover no request before a click, one request per click, cached repeats, error handling, no idle polling, and only loopback or Loko ever contacted.
- **Real check:** one click, on train 19819, returned a report updated 08:31 IST showing a departure from DRL at 08:26, 7 minutes late. It was rendered beside the WTT schedule (`qa/09-live-report-real.png`).
