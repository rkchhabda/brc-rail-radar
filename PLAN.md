# BRC Rail Radar: plan

What the program does now, what comes next, and how other railway data will be added.

## Where things stand (December 2026)

**Desktop CSV staging · 1.5.0** — [Template and validation](MOVEMENT_CSV.md). Export scheduled events by IST date and associate local actuals with unique dated services. Awaiting a redacted ICMS sample for native mapping and field comparison. No direct ICMS connection.

**Navigation and display · 1.4.0** — [QA findings and regression coverage](QA_1.4.md). Cross-board navigation, direct record links, responsive panels, compact train rows and reduced-motion styling.

**Monitoring · 1.3.0** — Priority checks, sampled board RT, interval recovery and losses, scheduled list changes, browser connectivity and optional Windows file refresh. The simulated day passed. Pending work includes a real 24-hour test and an authorised data source for unattended reports. See [input format and field trial](SUPERVISOR.md).

**Four-board display · 1.2.0** — [Open boards](https://rkchhabda.github.io/brc-rail-radar/?view=boards) · [Usage and limits](SUPERVISOR.md). Simultaneous ST, BRC, GER and GDA lists, direction and service filters, optional 12-second list cycling, shared on-demand reports, event comparisons and interval averages are implemented. Next, verify legibility at the intended viewing distance and test extended operation on the target PC. No unattended live polling or operational commissioning.

**Supervisor pilot · 19 December 2026** — [Usage, coverage and limitations](SUPERVISOR.md). Board 1 now covers ST–MYG. Board 2 covers MYG–BRC and the PIO and BJW approaches. Three service colours, separate direction lists, on-demand event comparisons and listed formation are available. Maintenance blocks are deferred. No bunching alerts. All 1,627 public timetable legs now have board assignments. The ST, BRC, GER and GDA filters follow the agreed section list. BRC–PRTN changes boards at VS. BJW–CYI belongs to BRC. See the supervisor guide for branch coverage gaps. The schematic distinguishes single and double lines. Single lines use even UP and odd DOWN. The 45 mixed-direction legs stay separate from UP and DOWN. Eight further legs via VS require a fresh matched report for direction. Next, source public timings for the missing branches, check intermediate timing coverage and conduct the target-PC trial.

| Area | State |
|---|---|
| Public website | [GitHub Pages](https://rkchhabda.github.io/brc-rail-radar/) uses a separate open timetable. At commit `207be2a` the snapshot contains 82 stations, 393 trains and 1,627 legs. |
| Local timetable data | WTT No. 99, Vadodara Division. Extracted automatically, **not yet reviewed** (provisional): 580 trains on the map (486 WTT, 94 TrainRadar fallback), 97 stations, 7,305 movement legs. |
| Map | Geographical map plus a schematic view for Surat–Vadodara, Vadodara–Ahmedabad and Vadodara–Godhra, with branches where the data connects. |
| Program | One file, `BRCRailRadar.exe`, with three ways to view: app window, wall display and Windows screen saver. Runs on another PC with nothing to install. |
| Live positions | One-off **unofficial** check per train on click (Loko / Where Is My Train). No automatic updates. |
| Official systems | None connected. ICMS is not connected. |

Keep the source and limitations visible. The public dashboard uses unofficial reports. The local timetable remains provisional. Neither display provides movement authority.

---

## Phase 1D: make the current data trustworthy

The display is only as good as the timetable behind it. Do this before the wall display is relied on.

1. **Confirm the running-days reading** with the timetable section. The app currently treats "Days of operation" as the day of the printed time at this division (157 of 158 test columns agreed).
2. **Review the 663 sampled cells** and record errors in the `correction` table. Each correction needs only a snapshot rebuild, not a full re-import.
3. **Read the 49 pages with the other table layout** and the 88 columns with no readable running days.
4. **Match the remaining unmatched station rows** (listed in `DATA_GAPS.md`) and fix the wrongly matched ones (KRSA, KLL, GG …) by hand.
5. **Settle the WTT No. 98 engineering-allowance discrepancy**. Allowances stay out of movement until then.
6. **Mark reviewed data as verified.** The app already keeps WTT, fallback and reported sources apart. Add a *verified* state per train and section, so the banner can say which parts are reviewed.

Done when: a sample check of 100 trains against the printed WTT shows no wrong times or days, and `DATA_GAPS.md` holds only items accepted as known limits.

---

## Phase 1E — Live reports, speed and sectional performance

**In progress · 18 December 2026**

Start with the existing public dashboard. Phase 1D review continues in parallel. Keep Phase 2 expansion and Phase 3 ICMS integration independent of this pilot. No change to the public snapshot, Windows executable or wall configuration is required for this planning update.

### 1E.1 — Establish what the providers actually report

[Live data audit](LIVE_DATA_AUDIT.md) — One WIMT-requested response inspected. No explicit measured speed identified. The cache and report-selection fixes passed 26 local tests. Ixigo and RedBus response validation remains pending. Current speed stays unavailable. Continue with verified sectional averages under 1E.2.

1. Review the [Loko API documentation](https://loko.devh.in/docs) and the current flow through `live.js`, `live-manager.js` and `app.js`. Start with WIMT on `POST /api/v1/train/live/status`. Check Ixigo and RedBus separately through explicit user selections. Verify each provider identifier and response shape before enabling it. Never fan out requests on one click.
2. For a selected train and origin date, compare a moving run, a halt and a train crossing midnight as examples become available. Record field paths, units, timestamps, nulls and evidence in `LIVE_DATA_AUDIT.md`. Distinguish documented, observed, derived and unverified fields. Capture no raw passenger or restricted records in Git. Use synthetic fixtures for repeatable tests.
3. Explicitly check whether any provider returns instantaneous speed, how it is measured, its unit and observation time. Investigate coordinates, kilometre position, reported station, arrival, departure, pass, delay, cancellation, next station, platform and ETA. A field named speed, a station coordinate or an ETA alone cannot establish a current measurement.
4. Keep requests user-initiated. Retain the 60-second client cache, minimum three-second spacing, timeout and backoff. Key requests, cached responses and displayed observations by provider, train number and origin date, plus variant where available. Ignore late responses after a selection change. Require separate provider permission for polling or server-side collection.

**First deliverable** — A provider-by-field matrix, parser tests and a decision for each provider on whether measured speed can be displayed. Missing speed does not block sectional averages or station boards.

### 1E.2 — Speed display and timing comparison

**Implemented 18 December 2026** — [Results and limitations](PHASE_1E2.md). Public map and train panel tested with synthetic observations. Instantaneous speed and model estimates remain disabled. The four-station pilot follows in 1E.3.

| Display | Evidence and calculation | When unavailable |
|---|---|---|
| Current speed | A documented instantaneous measurement with known units, matching run, source and fresh observation time. Convert to km/h. Use GPS only when the provider confirms GPS provenance. | Show an em dash and reason. Never substitute maximum speed, delay, a halt flag or animation speed. |
| Last section AVG | 3,600 × verified route km / elapsed seconds between an observed departure or pass at A and the next observed arrival or pass at B. Show endpoints, interval and age. | Suppress for an ambiguous path, missing distance, diversion, non-positive interval or estimated event. Label multi-section intervals separately. |
| Scheduled AVG | Use scheduled times over the same verified route and endpoints. | Leave blank if the schedule or route is incomplete. |
| EST or Off | EST is optional and requires a documented, validated model. Off hides speed labels. | Leave EST disabled until validated. |

- Start in the selected-train panel. Provide a compact optional label on both maps. Show TT, reported time, signed difference, station, event, source and observation age together. Keep the existing maximum-speed field separate.
- Define freshness from observed provider cadence before enabling current speed. The existing 30-minute report threshold is unsuitable for instantaneous speed. A cache hit or recent fetch must never reset observation age. Preserve a genuine measured zero. Reject invalid units, future observations and stale readings.
- Match visits by run, station sequence and event type. Normalise epoch seconds and milliseconds before comparison. Use full timestamps across IST midnight. Keep reported events separate from ETA, simulation and replay.

### 1E.3 — Intermediate stations and station boards

**Four-station pilot implemented 18 December 2026** — [Board usage and verification](PHASE_1E3.md). The public snapshot supplies dated events. Live station reports are requested on demand. Train reports now include intermediate rows between matched points. Separate station schedule reconciliation and the bidirectional non-stop endpoint comparison remain open.

- Inspect `/api/v1/train/live/nostop` against `/api/v1/train/schedule` for BH–BRC in both directions. Determine whether each intermediate point has a reported pass, a prediction, a timetable entry or only a station name. Never infer an observed pass from geometry.
- Pilot `/api/v1/station/live` and `/api/v1/station/schedule` at BRC, BH, ANND and GDA. Show departures, passes and arrivals where supported, with a selectable window, report time and coverage. Link station rows back to the correct dated train. Retain the offline schedule when a lookup fails.
- Check route geometry and station coordinates where needed. Use reviewed route lengths along the actual alignment. Do not use endpoint straight-line distances for speed.

### 1E.4 — Section performance and delay history

**Implemented 18 December 2026** — [Section performance, timetable checks and history](PHASE_1E4.md). Four sections, unassigned runs, observed versus scheduled grouping, completed stops and daily delay charts. The combined train history provides station samples. Separate station-only history was not required. Next is Phase 1E.5 acceptance.

- Apply the four existing monitoring groups in both views. Count distinct runs once in division totals. Show unassigned runs and missing reports. Distinguish the section of the latest observation from the scheduled section.
- Calculate running time lost as observed elapsed time minus scheduled elapsed time. Calculate recovery as entry delay minus exit delay. Calculate excess halt as observed dwell minus scheduled dwell, showing only positive excess. Use comparable observed events and show missing inputs explicitly.
- Evaluate `/api/v1/train/delay_history` and `/api/v1/train/station_delays` for user-selected historical comparisons. Verify period, sample size and granularity before offering trends. Keep public-source results separate from official performance returns.

### 1E.5 — Acceptance and release

**Public pilot tested 18 December 2026** — [Results, reproduction steps and remaining acceptance checks](PHASE_1E_REPORT.md).

- [x] Test data matching, average speed, recovery, stale and unavailable data, request failure and rate limiting.
- [x] Check both maps, all four boards, totals, navigation, replay and offline report fallback. Test three screen sizes and four panel combinations.
- [x] Check public snapshot provenance, local asset delivery and Windows startup on a separate runner. Retain the previous web revision for rollback.
- [ ] Validate additional providers and measured speed if supported. Keep these features unavailable until verified.
- [ ] Review the through-route mappings and run the office display trial on the target Windows PC before commissioning.

**Completion** — Every displayed value has a source or a reproducible calculation. Unsupported fields stay unavailable. An unattended deployment still requires the Phase 4 trial and applicable approval.

---

## Phase 2: other railway data

The program is ready for more data now: the **data file** described in README §3 (`brc-rail-radar-snapshot/1`). Load it with the menu or `--load-data` and it is merged with the built-in Vadodara data.

### 2.1 Steps for a new division or section

1. **Collect** the WTT (PDF) and any station list with codes and kilometres.
2. **Extract.** If its tables look like WTT No. 99's, `wtt_extract.py` may read them directly. Otherwise add a reader for that layout. Leave unreadable values empty, as now.
3. **Place stations** using TrainRadar positions (already on the PC for all of India), or a station list with coordinates.
4. **Build legs** only between consecutive timing points on a known track path. Unconnected stretches are left out, not bridged.
5. **Export** a data file and check it on one PC with `--status` and the app's health line.
6. **Hand out** the file to the other PCs (USB or approved network share): `BRCRailRadar.exe --load-data FILE --replace`.

### 2.2 Program work needed for many divisions

| Item | Why | Effort |
|---|---|---|
| Generalise `import_wtt.py`: division name, section list and corridor colours from a settings file, not built in for Vadodara | Each division can then be imported the same way | Medium |
| Record each feed's name on its legs and stations, and show it in the train and station panels | Shows which document every time came from when several feeds are loaded | Small |
| Feed priority: a newer or verified feed replaces older legs of the same train and section, instead of adding to them | Stops two timetables showing the same train twice | Medium |
| Choice of division on the map, and fit to that division | Control offices see their own area first | Small |
| Schematic diagrams from settings, not built-in Vadodara lines | Other divisions get their own control diagram | Medium |
| Group-and-section index for very large data (all-India scale) | Keeps the display smooth with tens of thousands of legs | Medium |

### 2.3 Data update on many PCs

- **Now:** copy a data file and load it on each PC.
- **Next:** each PC can be pointed at a read-only folder on an approved office network share, for example `BRC_DATA_DIR` or a `feeds` setting, and picks up a new file at its next reload. No internet is needed.
- Every data file carries `meta.edition` and `meta.built_at`, and the screen shows them, so anyone can see which version a PC is running.
- Keep the previous file. Going back means loading it again with `--replace`.

---

## Phase 3: authorised movement data and source separation

| Option | What it gives | Needed first |
|---|---|---|
| **ICMS export** (authorised) | Official actual arrival and departure times | Permission from the competent authority, an agreed export format, and a read-only link. No direct ICMS connection without approval. |
| **Loko server-side access** (subject to agreement) | Unofficial updates within confirmed coverage and access terms | Written permission from Loko, a decision that unofficial data may appear on the wall, and clear labelling |
| Click-to-check (exists now) | Unofficial check of one train | Nothing; already built |

Whatever the source, actual positions must be drawn **separately** from scheduled positions. Never mix the two, and always label actual positions with their source and age.

---

## Phase 4: dependable unattended display

| Item | Purpose |
|---|---|
| **72-hour soak test** on a wall PC | Check memory, midnight rollover and the 6-hour reloads over several days |
| **Watchdog** | Restart the wall display if Edge closes or freezes. Start it automatically at Windows logon. |
| **Several screens** | Choose the monitor for the wall display or screen saver. The primary screen is used now. |
| **Offline map check** | Confirm the display never needs the internet (already true: no map tiles are downloaded) |
| **Code signing** of the exe | Removes the SmartScreen warning and helps antivirus acceptance. Needs a railway or organisation certificate. |
| **Installer (MSI) and IT deployment** | Lets IT push the program and screen saver to many PCs through group policy |
| **Version check** | The menu shows the program and data versions. Later, it warns when a PC's data is older than the office copy. |

---

## Phase 5: control-office features (after acceptance)

- Delay overlay when official actuals exist: colour by late, early or on time.
- Time–distance diagrams for scheduled movements. A timetable cannot establish actual block occupancy.
- Station board view for platform displays.
- Printable train graph (time–distance chart) for a chosen section and hour.

---

## Decisions still needed from the user or the office

1. Who approves the WTT data as *verified*, and how is that recorded?
2. Which divisions or sections come next, and who supplies their WTT?
3. Is unofficial Loko data allowed on unattended wall screens (Phase 3), or only on click as now?
4. Can a code-signing certificate and IT deployment be arranged for wider roll-out?
5. Which PCs are authorised to hold the WTT-derived data?
