# Milestone 1B: WTT extraction and TrainRadar reconciliation

Run on 18 Dec 2026 on the development PC. Everything below was actually executed. The figures come from the last full import (`import_run`, 08:27:38 IST). The user decided to proceed with whatever WTT data is usable and to leave verification pending. So nothing here has had departmental review, and every record is labelled provisional.

## Results

| Measure | Result |
|---|---|
| PDF pages processed | **332** (Part 1: 158, Part 2: 174). All pages read and cached with word boxes. |
| Timetable tables recognised | 83 label pages, each paired with its facing continuation page where present (67 paired) |
| Station rows extracted | **1,010** in 83 tables. 837 matched to a station code, 173 unmatched. |
| Distinct stations extracted (matched) | **97** |
| Stations mapped (coordinates + connected track) | **97** |
| Train columns / distinct train numbers extracted | 1,095 columns / **512** trains |
| Trains mapped for animation | **580**: 486 on WTT timings, 94 TrainRadar fallback |
| Timetable events imported | **12,910** timing cells (HH:MM:SS) → 10,878 visits (9,420 at matched stations): 7,750 passes, 1,834 halts, 1,294 table start/end rows |
| Movement legs | 7,305: 6,943 WTT and 362 TrainRadar fallback |
| Connected railway sections | **258** mapped links: 148 direct, 110 composed |
| Running days | 241 daily, 621 weekday lists, 23 "except" columns, 210 unparsed |
| Allowance values captured (excluded from movement) | 201 values for 153 trains |
| Skipped records | See below and DATA_GAPS.md |

By corridor (WTT legs / fallback legs / trains):

- Surat–Bharuch–Vadodara: 3,733 / 73 / 364
- Vadodara–Anand–Ahmedabad: 2,181 / 178 / 503
- Vadodara–Godhra: 723 / 30 / 159
- Branch lines: 306 / 81 / 57

### Skipped or excluded records

| Count | Record |
|---|---|
| 49 + 4 + 1 + 2 | Pages: unparsed layouts, unaligned continuations, missing number bands |
| 173 | Station rows not matched (their 1,458 timed visits are kept but not used as anchors) |
| 27 rows + 2 stations | Matches contradicted by implausible speeds, treated as unmatched |
| 172 | Out-of-sequence times dropped |
| 201 | Allowance cells kept out of timings |
| 88 / 23 / 6 | Columns without a calendar / with fewer than 2 mapped stations / with an unreadable number |
| 112 / 58 / 37 / 58 / 12 | Legs: invalid time / implausible speed / too many unmatched rows / outside extent / no connected geometry |

## How it works

- `wtt_extract.py` reads the word boxes. Each **label page** has the station column, the A/D marker column and the first train columns. Its **facing page** carries more train columns on the same printed rows. The facing page is aligned by a fitted linear y-transform (scale ≈ 0.99), found by offset voting between A/D rows and time-row clusters. Before this, about half of all printed timings were skipped.
- Station names are matched per label line using the printed `(CODE)`, then the exact name, then a fuzzy name (difflib, OCR digit→letter repair), then a bare code. Hits further than 90 km from the page's code-confirmed stations are rejected. Hits are assigned to station rows by a monotonic alignment that fits the vertical offset between a printed name and its A row.
- Each column's header gives the train number band (anchored on the "Train number" label), a name/type line (category from words such as S.F., Exp., MEMU, Duronto), days of operation, maximum speed, load and the "from page" reference. Each header word is assigned to the nearest attribute line.
- Cells are read only when exactly one time token sits in the row and column window. Seconds are preserved. Midnight rollover inside a column is a drop of more than 6 h. A smaller drop is treated as an error and removed.
- Rows labelled "Allowance Provided / Recovery time Provided" are separated from station rows and stored in `allowance`.
- `import_wtt.py` stores everything in `%LOCALAPPDATA%\BRC-Rail-Radar\brc.sqlite`, outside Git. Tables: `source_document`, `page`, `wtt_table`, `wtt_row`, `wtt_column`, `wtt_cell`, `allowance`, `reference`, `visit`, `leg`, `section`, `station`, `gap`, `correction`, `import_run` and `snapshot`. Every record keeps its source: PDF hash, page, column, row and word box for WTT; the commit SHA for TrainRadar.
- **Repeatable:** each run replaces derived rows inside one transaction. PDF pages are cached by SHA-256 and not re-read. Two consecutive full imports gave identical counts with no duplicate visits or legs (see `db_qa.py`).
- **Corrections without rebuilding:** add rows to `correction` (`target` = cell id `…:<row>:a|d` with field `exclude` or `seconds`, or `<table>:<row>` with field `station`) and run `import_wtt.py --snapshot-only` (about 10 s). Extracted evidence is untouched. The running server picks up the new snapshot automatically.

## TrainRadar use

- Station coordinates, track alignments and route links come from TrainRadar `738838a5` (OSM, ODbL). Links between WTT stations are composed only through adjacent mapped links, and only if they stay close to the direct distance. Provisional geometry (flag 32) is excluded.
- TrainRadar calendars are used only when the WTT days cannot be read. They are rotated to the local day using the train's TrainRadar day offset at this station.
- TrainRadar timings are used only for trains with no WTT leg at all, between Vadodara-division or WTT-matched stations. They are labelled "TrainRadar fallback" and can be hidden.
- Basemap: TrainRadar railway lines and Natural Earth land (public domain). The Survey of India outline and state boundaries are not used (restricted terms).

## Evidence for the running-day convention

The WTT mask was compared with the TrainRadar origin mask for 327 non-daily columns. 157 agree once the origin mask is rotated by the day offset at this division. Only 1 agrees with the unrotated mask alone. WTT days are therefore applied to the day of the column's first printed time. This needs confirmation (DATA_GAPS.md §4).

## Data handling

The PDFs were opened read-only. Raw text, extracted records, screenshots, logs and the database stay in the private data directory. Git holds only code and reports with counts. Nothing was uploaded or published, and no ICMS connection was made. During development the assistant was shown station-name label strings, digit-masked header samples, aggregate counts and application screenshots. The screenshots show train numbers, station codes and, in one train panel, a handful of scheduled timings. No page images were sent.

## Not done in 1B

Departmental reconciliation sheet and sign-off; structured facility, infrastructure and composition tables; the 49 unparsed pages; versioned snapshot switching with rollback (the snapshot is rebuilt in place; previous runs are logged in `import_run`).
