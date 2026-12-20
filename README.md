# BRC Rail Radar

A map of scheduled train movements for Vadodara Division, packaged as one Windows program that can also run as a screen saver.

> **PROVISIONAL DATA · NOT FOR TRAIN CONTROL**
> Positions are worked out from the timetable. They are not actual train positions. so do not use it for control decisions.

## Public demo site (open data only)

**https://rkchhabda.github.io/brc-rail-radar/** shows the same app, served by GitHub Pages from the `docs/` folder.

- **Public data only:** it uses TrainRadar's public timetable (pjay-in archive, CC BY 4.0) and OpenStreetMap track (ODbL) for the Vadodara Division area. It contains **no WTT data**: `build_site.py` never reads the WTT PDFs or the local database.
  - **Live NTES delays:** every 30 seconds the site reads delays from our own backend ([brc-rail-radar-backend](https://brc-rail-radar.duckdns.org/health), NTES boards of BRC, ANND, BH, GDA, PRTN and EKNR).
    - In **Live (NTES delay)** mode, the default, each train is drawn where the timetable had it that many minutes ago. Positions are estimates. Times marked ~ are timetable plus delay.
    - Trains without NTES data follow the timetable, as does every train if the backend is down. The footer shows the time of the last NTES read.
    - For testing: `?api=http://localhost:8000` uses a local backend and `?api=off` turns live delays off. Other addresses are ignored.
    - The Windows program does not use this.
  - **Live reports:** **Check live report** works on the site too. One request per click goes from the visitor's browser to Loko.
- **Rebuilding:** run `python build_site.py`, then commit `docs/`. The data licence is in `docs/DATA-LICENCE.txt`.
- **Yesterday's running position:** the **Yesterday** button above the section-wise table shows actual running for a past date, board by board, from the public daily records of [pjay-in/indian-railways-delays](https://huggingface.co/datasets/pjay-in/indian-railways-delays) (NTES-derived, CC BY 4.0).
  - A train's band on a board is its delay at its last halt on that board. The **DIVISION** row counts each train once, at its last halt in the division. Right time (TR) means 0 minutes late or less. NR means no reported time at that halt.
  - Selecting a count lists those trains with the delay at their first and last halt on the board and the change between them (plus is time lost).
  - Direction comes from the route between the first and last halts; a train with one halt in the division takes the train-number rule used on single lines. The direction and category filters apply.
  - Only passenger-carrying trains are included, and only halts: stations a train passes without stopping have no time in this data.
  - A date stays **provisional** until the daily file two days later has been read, because trains still running are added as later files arrive.
  - `.github/workflows/daily-running-records.yml` runs `build_yesterday.py` twice a day and commits `docs/actuals/`, keeping 31 days. To run it by hand: `pip install pyarrow`, then `python build_yesterday.py`.

---

## 1. The program: `BRCRailRadar.exe`

### What you get

The release folder is `C:\AI-Workspace\BRC-Rail-Radar\release\`. It sits outside Git, and it holds:

| File | Purpose |
|---|---|
| `BRCRailRadar.exe` | The whole application in one file, about 13 MB. Python, the web server, the map screens and the current timetable are all inside. |
| `BRC-data-snapshot.json` | The same timetable data as a separate file. Use it to update PCs that already have the exe. |
| `README.md`, `PLAN.md` | This guide and the roadmap. |
| `SHA256.txt` | Checksum. Use it to confirm a copy wasn't damaged or altered. |

### Running it on another Windows PC

1. Copy `BRCRailRadar.exe` to the PC, anywhere (for example `C:\BRC\` or the desktop). Don't install anything else.
2. Double-click it. A small menu opens.

Requirements:
- Windows 10 or 11, 64-bit.
- **Microsoft Edge**, which Windows already includes. If Edge is missing, Chrome is used. If neither is found, the default browser opens.
- No Python and no admin rights.
- No internet, except for the optional **Check live report** button.

The program is not code-signed, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info**, then **Run anyway**. Some antivirus products flag single-file Python programs. If yours blocks it, ask IT to allow the file, and use `SHA256.txt` to show it is the file you were given.

### The menu

| Button | What it does |
|---|---|
| **Open Rail Radar (window)** | Opens the full interactive app in its own window: search, train and station panels, playback, live-report check. Use it while working. |
| **Wall display (full screen)** | Shows the trains full screen with no controls, larger train numbers, and the screen kept awake. Use it on a control-room or office wall screen. Close with **Alt+F4**. |
| **Preview screen saver** | Runs the screen saver now. Move the mouse to end it. |
| **Install as Windows screen saver** | Makes the train display this user's Windows screen saver. Set **Start screen saver after … min idle** first (default 5). |
| **Remove screen saver** | Puts back the screen saver you had before. |
| **Load railway data file (.json)…** | Adds a new timetable data file (see section 3). |
| **Open data folder** | Opens `%LOCALAPPDATA%\BRC-Rail-Radar\`. |
| Status line | Shows which data is in use, when it was built, the train, station and leg counts, and whether the screen saver is installed. |

### Screen saver

Once installed, the train display appears full screen when the PC is idle for the chosen time. Move the mouse or press a key and it closes straight away, back to your desktop. If Windows is set to *"On resume, display logon screen"*, the lock screen shows as usual.

How it works:
- Install copies the exe to `%LOCALAPPDATA%\BRC-Rail-Radar\BRCRailRadar.scr` and sets the screen saver **for the current Windows user only**. No admin rights are needed.
- Your previous screen-saver settings are saved and restored by **Remove screen saver**.
- You can also choose it, or change the wait time, in Windows **Settings → Personalisation → Lock screen → Screen saver**. **Preview** works there. The small preview box stays blank, which is normal.
- If the screen saver is locked by group policy (common on office PCs), Windows ignores the setting. Use **Wall display** instead, or ask IT.
- The screen saver never shows error pop-ups. If something fails, it just closes.

### Command line

Each menu action can also be run from PowerShell or Command Prompt. That makes it possible to script it across PCs:

```text
BRCRailRadar.exe                          menu
BRCRailRadar.exe --open                   app window
BRCRailRadar.exe --wall                   full-screen wall display
BRCRailRadar.exe /s                       run as screen saver now
BRCRailRadar.exe --install-screensaver --minutes 10
BRCRailRadar.exe --remove-screensaver
BRCRailRadar.exe --load-data FILE.json [--replace]
BRCRailRadar.exe --status                 data source, counts, screen-saver state
BRCRailRadar.exe --serve [--port 8765]    server only, open http://127.0.0.1:8765/ yourself
```

An error prints `Error: …` and exits with code 1.

### Where it keeps things on each PC

Everything lives in `%LOCALAPPDATA%\BRC-Rail-Radar\` (one folder per Windows user):

| Item | Purpose |
|---|---|
| `feeds\*.json` | Data files you loaded |
| `BRCRailRadar.scr` | Screen-saver copy of the exe |
| `screensaver-previous.json` | Your old screen-saver settings |
| `browser-profile\` | Separate Edge profile for the display, so your normal browser is untouched |

Set the environment variable `BRC_DATA_DIR` to use a different folder.

**Uninstall:**
1. Run **Remove screen saver**.
2. Delete the exe.
3. Delete `%LOCALAPPDATA%\BRC-Rail-Radar\`.

### Using the app

| Control | Purpose |
|---|---|
| **Geographical / Schematic** | Choose a map, or a control-office line diagram: Surat–Vadodara, Vadodara–Ahmedabad, Vadodara–Godhra. |
| **Section filter** | Show one corridor only. |
| **Show fallback trains** | When unticked, only trains timed from the Time TAble are shown. TrainRadar fallback trains have a dashed outline. |
| **Station search, train search** | Click a result, or click any station or train on the map. |
| **Train panel** | Name, category, scheduled times along the route, source of each timing, and the route highlighted. |
| **Station panel** | Upcoming arrivals, departures and passing trains, plus Time Table reference notes. |
| **Pause, Live, Replay, 1×, 5×, 10×, 30×** | Playback. **Live** returns to the current IST time. |
| **Full screen** | Full-screen button, or F11. |

**Check live report**, in the train panel, makes one request to the third-party Loko service (Where Is My Train data) for that train only, and only when you click.
- The answer is shown as *reported (unofficial)* next to the Time Table times, with a yellow diamond on the map.
- Nothing updates automatically, and the scheduled markers never move because of it.
- Loko's terms forbid automatic or repeated polling, so the app doesn't poll.
- Without a click, the program makes no outside connection.

### Security and data handling

- The built-in server listens only on `127.0.0.1` (this PC). Other computers cannot connect to it.
- No ICMS or other railway system is connected.

---

## 2. What the data is

| Source | Used for | Marked in app as |
|---|---|---|
| TrainRadar (open data, commit `738838a5`) | Track geometry, station positions, and timings only for trains with no WTT timing | **TrainRadar fallback** (dashed) |
| Loko live reports | One-off unofficial check on click | **reported (unofficial)** |

Known gaps are listed in `DATA_GAPS.md`:
- 49 pages use a layout that is not read yet;
- 88 columns have no running days;
- some stations are unmatched;

Allowances are stored but never used to move trains. Counts and test results are in `MILESTONE_1B_REPORT.md` and `MILESTONE_1C_REPORT.md`.

---

## 3. Adding other railway data later

The program reads the built-in timetable and then adds every file in `%LOCALAPPDATA%\BRC-Rail-Radar\feeds\`. To add data on a PC:

- use **Load railway data file (.json)…** in the menu, **or**
- run `BRCRailRadar.exe --load-data other-division.json`, **or**
- copy the `.json` file into the `feeds` folder.

New data appears the next time a window opens: the screen saver picks it up on its next start, an app window when you press F5, and the wall display on its automatic reload every 6 hours (or when you restart it). The menu status line lists each feed by name. `--replace` removes the earlier feed files first. The built-in data always stays.

Rules for merging:
- Stations, paths, train details and facilities with the same key are **replaced** by the feed. Stations with new codes are added.
- Movement legs are **added**. A leg that exactly repeats one already loaded (same train, stations, times, days) is dropped.
- A file that fails validation is skipped, and its problem is shown in the status line. The rest of the data still loads.

### Data file format `brc-rail-radar-snapshot/1`

A UTF-8 JSON object, up to 300 MB. Required: `stations`, `paths`, `legs`. Optional: `meta`, `trains`, `facilities`, `basemap`.

```jsonc
{
  "meta": {
    "format": "brc-rail-radar-snapshot/1",
    "edition": "Ratlam Division WTT No. 12 (example)",
    "built_at": "2027-01-10T10:00:00+05:30"
  },

  // code -> [longitude, latitude, name, wttRowCount, corridor]
  "stations": { "BRC": [73.1810, 22.3110, "Vadodara Jn", 4, "Vadodara–Ahmedabad"] },

  // path key -> list of [longitude, latitude] points along the track.
  // The key is the two station codes sorted alphabetically and joined by "-",
  // and the points run from the first code to the second.
  "paths": { "ANND-BRC": [[72.95, 22.55], [73.05, 22.45], [73.18, 22.31]] },

  // one leg = one train moving between two consecutive timing points
  "legs": [
    ["12009", "BRC", "ANND", 30600, 32400, 120, 127, 0, "ANND-BRC", "Vadodara–Ahmedabad",
     "WTT local day", "", "halt", "A"]
  ],

  // train number -> details shown in the train panel (all optional)
  "trains": { "12009": { "name": "Shatabdi Express", "category": "Shatabdi" } },

  // station code -> reference notes shown in the station panel
  "facilities": { "BRC": [{ "category": "infrastructure", "text": "…", "page": "3" }] },

  // background drawing: track lines and land outline
  "basemap": { "rails": [[[lon, lat], …]], "land": [[[lon, lat], …]] }
}
```

**Leg fields, in order:**

| # | Field | Meaning |
|---|---|---|
| 0 | train number | Text, for example `"12009"` |
| 1 | from | Station code. Must exist in `stations`. |
| 2 | to | Station code. Must exist in `stations`. |
| 3 | start | Departure from *from*, in seconds after midnight IST of day 0. |
| 4 | end | Arrival at *to*, in seconds. Must be greater than *start*. Can pass 86400 for after-midnight running. For example, 23:50 to 00:20 is `85800` to `87600`. |
| 5 | dwell | Halt at *to*, in seconds (0 if passing). |
| 6 | running days | Bit mask for the weekday of day 0: Sunday = 1, Monday = 2, Tuesday = 4, Wednesday = 8, Thursday = 16, Friday = 32, Saturday = 64. Daily = 127. |
| 7 | source | 0 = timetable (WTT); 1 = fallback (dashed, can be hidden). |
| 8 | path key | Key into `paths`. A leg whose path is missing is not drawn. |
| 9 | corridor | Section name, used by the section filter. |
| 10 | calendar note | Free text describing how the running days were read. |
| 11 | evidence note | Free text, may be empty. |
| 12 | kind at *to* | `"halt"` or `"pass"`. |
| 13 | variant | Free text separating two timetables of one train number, for example days or sections. |

Rules that keep the display honest, all applied by the app:
- Draw a leg only between two real timing points on a known track path.
- Never join stations across a gap in the line.
- Leave unknown values empty. Don't guess them.

---

## 4. Building the exe (developer PC)

```powershell
Set-Location 'C:\AI-Workspace\BRC-Rail-Radar\radar'
.\START_APP.ps1 -Rebuild        # 1. re-import WTT + TrainRadar into the local database
.\build_exe.ps1                 # 2. build release\BRCRailRadar.exe with that data inside
.\build_exe.ps1 -NoData         #    or: an exe without data (load a data file on each PC)
& "$env:LOCALAPPDATA\BRC-Radar-venv\Scripts\python.exe" -B export_snapshot.py D:\out\brc-data.json   # data file only
```

- `build_exe.ps1` creates its own build environment (`%LOCALAPPDATA%\BRC-Radar-build-venv`, PyInstaller 6.22.3) the first time it runs, and writes `SHA256.txt`.
- Program source: `desktop.py` (launcher, server, screen saver, data merging), and `app.html`, `app.css`, `app.js`, `sim.js`, `live.js` (the screens).
- On a PC that has the development database (`%LOCALAPPDATA%\BRC-Rail-Radar\brc.sqlite`), the exe uses that database rather than its built-in copy, so corrections show up without rebuilding.

---

## 5. Development version (browser, from source)

Double-click `START_APP.bat`, or in PowerShell:

```powershell
.\START_APP.ps1            # starts the backend and opens http://127.0.0.1:8765/
.\START_APP.ps1 -Rebuild   # re-import WTT + TrainRadar first (about 30 s)
.\STOP_APP.ps1
```

`http://127.0.0.1:8765/?view=wall` shows the wall layout in a normal browser.

### Data locations (private, outside Git)

- `%LOCALAPPDATA%\BRC-Rail-Radar\brc.sqlite`: imported records, gaps, corrections, snapshot.
- `%LOCALAPPDATA%\BRC-Rail-Radar-ref\trainradar`: pinned TrainRadar checkout `738838a5`. Override with `BRC_TRAINRADAR`.
- Source PDFs: the parent folder of this repository (read-only).

### First-time setup of the import environment

```powershell
$venv = Join-Path $env:LOCALAPPDATA 'BRC-Radar-venv'
python -m venv $venv
& "$venv\Scripts\python.exe" -m pip install pymupdf==2.2 pillow==13.0.0 playwright==1.66.0
& "$venv\Scripts\python.exe" -m playwright install chromium
```

### Corrections

Insert a row into the `correction` table, then rebuild only the snapshot:

| target | field | value |
|---|---|---|
| `<cell id>` e.g. `<sha>:<page>:<col>:<row>:a` | `exclude` | `1` |
| `<cell id>` | `seconds` | corrected time in seconds after midnight |
| `<table id>:<row>` | `station` | station code |

```powershell
& "$env:LOCALAPPDATA\BRC-Radar-venv\Scripts\python.exe" -B import_wtt.py --snapshot-only
```

The development app and the exe on this PC use the new snapshot the next time a window opens or is refreshed. For other PCs, export a data file and load it there with `--replace`.

### Tests

```powershell
$py = "$env:LOCALAPPDATA\BRC-Radar-venv\Scripts\python.exe"
node --test sim.test.mjs        # movement engine
node --test live.test.mjs       # live-report parsing and request discipline
node --test test.mjs            # 1A synthetic regression
& $py -B app_qa.py              # browser acceptance (server running; BRC_URL to test another server, e.g. the exe's --serve)
& $py -B db_qa.py               # import repeatability and corrections (works on a copy)
& $py -B browser_qa.py          # 1A wall regression
```

### 1A source audit (unchanged)

```powershell
& $py audit.py .. --dn 1:16 --up 1:121
& $py anchors.py ..
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\verify_anchors.ps1
```

The private review is at `/review`, and the 1A synthetic wall at `/demo` (development server only).
