# BRC Rail Radar: rules for coding agents

Purpose: punctuality monitor for Vadodara Division control boards ST, BRC, GER and GDA.
Users: wall display in the chief controller's office, and officers' PCs. Not a passenger app.
Plan and decisions: "BRC Division punctuality monitoring plan" (Claude Doc kept by the owner).

## Decisions (fixed)
- Right time = 0 minutes late or less. Bands: TR, 1-10, 11-30, >30, NR (no reported time).
- Punctuality is judged at division exit: ST (to Mumbai), GER (to Ahmedabad), GDA (to Ratlam).
  CBY, KTNA, MDSA, EKNR, TDRD are terminal stations. Trains starting in the division are also
  judged on right-time start.
- Estimated exits (no halt at ST/GER/GDA) count in the headline Exit RT, shown apart from
  measured ones, only while validate_exit_estimates.mjs gives a median absolute error of
  5 min or less at every exit (18 Nov-18 Dec 2026, BJD inside the division: ST 5, GER 2,
  GDA 3; ST was 6 over 5-18 Dec alone). Otherwise set ESTIMATES_IN_HEADLINE in yesterday.js
  to false and show them on their own line.
- Reporting day 00:00-24:00 IST. Passenger-carrying trains only (no SUB, no goods).
- Board boundaries come only from network-config.js (MONITORING_GROUPS).
- Time lost on a section crossing two boards is split by track km on each board (standing in
  for scheduled running time, which the records do not have at boundaries) and labelled
  "estimated split".
- A halt at a station shared by two boards (MYG, VS, BJW, PIO, ANND) counts against the board
  the train came from; if it is the train's first halt in the division, against the next board.
- No loss causes are recorded.

## Data rules
- Actuals come from docs/actuals (build_yesterday.py, pjay-in, CC BY 4.0). Keep the attribution.
- Track distances come from TrainRadar 738838a5 via build_exit_distances.py (OpenStreetMap,
  ODbL). Keep the credit in docs/DATA-LICENCE.txt.
- Never present an estimate as an actual. NR is never counted as right time.
- Loko live data only on a person's click (Loko's terms: "use the API when a person is doing something"; no repeated or automated calls). "Refresh live" reads the live map once and the seven station feeds in live-monitor.js per press, 3.5 s apart, at most once a minute. No timers or auto-refresh that call Loko unless Loko gives written partner approval (https://loko.devh.in/contact); record it in DECISIONS first.
- NTES delays (ntes-live.js) come from our own backend and are read automatically every 30 s, on the public site only. This is not Loko, so the click-only rule above does not apply. The Windows program must not call it. "Expected" trains have a delay but no reported position: label their times and positions as estimates.
- No caution-order or level-crossing data in the repo or the app.
- Never commit .xlsx, .pdf, .sqlite or anything from the parent folder.
- ICMS exports (platform occupation charts in "PF OCCUPATION", anything headed "ICMS") stay on the PCs. The station view reads them in the browser (pf-chart.js) and keeps them in localStorage only. Never convert them into a file in the repo, a test fixture or docs/; tests use made-up chart lines.

## Code rules
- Plain ES modules and SVG; no build step, no npm dependencies.
- Logic goes in pure modules with node:test tests (like yesterday.js / yesterday.test.mjs).
- New front-end files (modules and the JSON files they fetch) must be added to serve.py,
  desktop.py, build_exe.ps1, build_site.py and public_windows.py.
- Before finishing: node --test *.test.mjs test.mjs passes, and docs/ is rebuilt with
  build_site.py (restore docs/snapshot.json with git checkout if only built_at changed).
- One task per branch, started from an up-to-date main. Push the branch and open a pull
  request. Never push to main, and never push to a branch whose pull request is merged.
