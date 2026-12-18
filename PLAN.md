# BRC Rail Radar: plan

What the program does now, what comes next, and how other railway data will be added.

## Where things stand (December 2026)

| Area | State |
|---|---|
| Timetable data | WTT No. 99, Vadodara Division. Extracted automatically, **not yet reviewed** (provisional): 580 trains on the map (486 WTT, 94 TrainRadar fallback), 97 stations, 7,305 movement legs. |
| Map | Geographical map plus a schematic view for Surat–Vadodara, Vadodara–Ahmedabad and Vadodara–Godhra, with branches where the data connects. |
| Program | One file, `BRCRailRadar.exe`, with three ways to view: app window, wall display and Windows screen saver. Runs on another PC with nothing to install. |
| Live positions | One-off **unofficial** check per train on click (Loko / Where Is My Train). No automatic updates. |
| Official systems | None connected. ICMS is not connected. |

The rule that does not change: until the data is reviewed and the program is formally accepted, every screen shows **PROVISIONAL DATA — NOT FOR TRAIN CONTROL**.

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

## Phase 3: actual train running (official)

| Option | What it gives | Needed first |
|---|---|---|
| **ICMS export** (authorised) | Official actual arrival and departure times | Permission from the competent authority, an agreed export format, and a read-only link. No direct ICMS connection without approval. |
| **Loko server-side access** (free on request) | Automatic unofficial positions for all trains | Written permission from Loko, a decision that unofficial data may appear on the wall, and clear labelling |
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
- Conflict and occupancy views per block section, built from the schedule.
- Station board view for platform displays.
- Printable train graph (time–distance chart) for a chosen section and hour.

---

## Decisions still needed from the user or the office

1. Who approves the WTT data as *verified*, and how is that recorded?
2. Which divisions or sections come next, and who supplies their WTT?
3. Is unofficial Loko data allowed on unattended wall screens (Phase 3), or only on click as now?
4. Can a code-signing certificate and IT deployment be arranged for wider roll-out?
5. Which PCs are authorised to hold the WTT-derived data?
