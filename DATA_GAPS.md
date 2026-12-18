# Data gaps and unresolved items

Status as of 18 Dec 2026 (import run `full`, snapshot built 08:27:38 IST). Source: Vadodara Division WTT No. 99, two searchable PDFs (332 pages), plus TrainRadar reference commit `738838a5`.

Everything shown in the application is **provisional and unreviewed**. Per-record details sit in the private database (`%LOCALAPPDATA%\BRC-Rail-Radar\brc.sqlite`, table `gap`, and `wtt_row`/`wtt_cell` for evidence). They are not kept in Git. Counts below are reproducible with `import_wtt.py`.

## 1. Carried over from Milestone 1A (still open, not blocking)

| Item | Status | Handling now |
|---|---|---|
| Edition currency and amendment precedence (WTT 99, w.e.f. 01-01-2026) | Not confirmed by the custodian. No correction slips supplied. | Treated as the working edition. Labelled "provisional" everywhere. |
| 18 manifest pages with no printed-page anchor (Part 1 pp. 1–4; Part 2 pp. 59, 67–69, 75, 76, 100, 102, 153, 154, 158, 172–174) | Unresolved | Not needed for extraction. PDF page numbers are used as evidence keys. |
| 663 sampled 1A cells (266 DN, 397 UP) | Retained unchanged in `cells.json` / `review.html` | Still awaiting departmental verification. Not used to gate the preview. |
| Possible "No. 98" reference in the engineering-allowance text (Part 1 PDF p. 7, text-layer hit on p. 84) | Pending custodian check | All allowance values are excluded from movement calculations (see §5). |

## 2. Pages not converted to timings

| Count | What | Reason |
|---|---|---|
| 49 | Pages with ≥20 time tokens that are not part of a recognised label/continuation spread | Different table layouts. Includes the Part 2 block around PDF pp. 50–70 (several landscape pages), plus pp. 162–169. They need their own layout reader. |
| 4 | Continuation pages whose rows could not be aligned to the facing label page | Linear y-fit found fewer than 70 % row matches |
| 1 | Continuation page without a readable train-number band | |
| 2 | Label pages without a detectable train-number band | |

## 3. Station matching (WTT label → TrainRadar code)

1,010 station rows in 83 tables. 837 are matched (540 by printed code, 148 by exact name, 121 by fuzzy name, 28 by bare code) and **173 are unmatched**.

- Unmatched rows are mostly timing points that TrainRadar does not hold: yards (Vadodara Yard, Vatva Yard, Karachiya Yard), cabins (South Cabin, Kankariya South Cabin) and OCR-damaged labels. Their timings are kept in the database (1,458 visits) but are not used as animation anchors. Movement spans at most two such rows; 37 longer spans were not drawn.
- 97 distinct stations are matched and mapped.
- **Fuzzy matches (121 rows) need review.** Each `wtt_row` keeps method and confidence.
- **Position conflicts:** 2 stations (GG, KLL) where most WTT legs imply impossible speeds against the TrainRadar coordinate, and 27 individual printed rows where the matched code is likely wrong (involving AMLP, BJW, BRC, GTE, KRSA, NEP rows). All are treated as unmatched. KRSA is correct on the Godhra line tables, but a Bajwa–Ranoli table row (probably Karachiya Yard) was matched to it.
- 186 consecutive rows naming the same station (junction plus yard line) were merged into one halt.

## 4. Timings and calendars

| Count | Item | Handling |
|---|---|---|
| 12,910 | Timing cells read (seconds preserved, HH:MM:SS) | Imported |
| 0 | Cells with more than one candidate time | n/a |
| 172 | Times earlier than the previous row by less than 6 h (OCR or column-split error) | Dropped from the column. Listed in `gap`. |
| 112 | Legs with zero, negative or more than 4 h running time | Not animated |
| 58 | Legs implying more than 180 km/h or less than 2 km/h after conflict removal | Not animated |
| 210 | Columns whose "Days of operation" text could not be parsed (150 have no text at all) | TrainRadar days rotated to the local day where the TrainRadar day offset is unique. **88 columns stay without a calendar and are not animated.** |
| 131 | Columns in 13 tables whose UP/DN heading was not read | Direction is shown from the movement itself. The WTT direction field is left blank. |
| 6 | Columns with an OCR-damaged train number | Skipped |
| 23 | Columns with fewer than two mapped stations | Skipped |

**Running-day convention (evidence, needs confirmation):** In 157 columns, the WTT "Days of operation" mask equals the TrainRadar origin mask rotated by the TrainRadar day offset at this division. Only 1 column matches the origin mask alone. So the WTT days are read as the local days of the printed timings, not days at the train's origin. This is inferred from data agreement and needs confirmation by the timetable section.

Pass versus halt: a single printed time in mid-table is shown as a pass (7,750) and two times as a halt (1,834). This rule has not been checked against WTT typography for passing times.

## 5. Allowances, composition, facilities

- **Engineering allowance / traffic recovery:** 201 per-train values were found in "Allowance Provided / Recovery time Provided" rows (50 engineering-allowance candidates and 151 traffic-recovery candidates, across 153 trains). They are stored as `pending_review_excluded_from_movement`. Which row is engineering and which is recovery is inferred from label order and is **unverified**. No allowance is added to or deducted from scheduled times.
- **Reference lines** indexed for review: 53 engineering-allowance, 62 traffic-recovery, 122 composition/load, 11 facilities, 109 infrastructure and 175 calendar lines. They are not interpreted.
- **Composition:** no per-train formation row was detected. The "Normal/Max load" cell is kept as raw OCR text for 1,077 columns. It is a scheduled load, not an actual formation.
- **Station facilities:** only reference lines that mention a station name are shown, labelled "unreviewed". The facility tables (Part 2 pp. 88, 116–120) have not been parsed into structured fields.
- **Kilometre positions:** raw kilometre text is kept per row where it was read. It is not yet reconciled with a chainage datum and is not used for drawing.

## 6. Geometry and coverage

- 258 mapped links: 148 direct TrainRadar routes and 110 composed from adjacent mapped links when the composed track is no more than 1.45× the straight distance + 4 km. 12 WTT legs had no connected geometry and are not drawn. No straight-line jumps are drawn on the geographical map.
- Schematic mode is topology derived from the snapshot's 258 path keys and 97 mapped stations. It includes branch nodes where connected geometry is available.
- TrainRadar provisional geometry (flag 32) is excluded.
- Average simultaneous trains over 18 Dec 2026: 20.8 (17.2 on WTT timings), peak 34. This is below a full divisional picture, mainly because of §2, §3 and the 88 columns with no calendar.

## 7. Fallback data

94 trains with no usable WTT leg are shown from the TrainRadar public timetable (362 legs). They are limited to Vadodara-division and WTT-matched stations, drawn with a dashed outline, labelled "TrainRadar fallback" and can be hidden. Their timings are public archive inferences, not WTT.

## Review priorities

1. Custodian: edition currency, correction slips, the No. 98 allowance clause and the running-day convention (§4).
2. Timetable section: the 121 fuzzy station matches, the 29 conflict rows/stations and the pass/halt rule.
3. Extraction: layouts of the 49 unparsed pages, then the facility and allowance tables.
