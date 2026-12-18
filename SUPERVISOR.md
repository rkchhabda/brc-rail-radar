# Supervisor view · Vadodara Division

Open **Supervisor view** above the station boards. Select Division or one board. UP and DOWN have independent scrolling lists. Use the direction selector for a single list. The train group selector applies to this view. Select a coloured train number to return to its details. The public timetable determines which trains appear. A delayed train outside its scheduled interval can be missing.

| Board | Coverage |
|---|---|
| 1 | ST–MYG |
| 2 | MYG–BRC and the routes from BRC towards PIO and BJW |
| 3 | BJW–GER and ANND–CBY. ANN remains unresolved. |
| 4 | PIO–GDA, ANND–GDA, PRTN–DB–EKNR and DB–CTD–TDRD |

The public snapshot does not include every terminal or passing station. Ordered paths follow timetable directions. A scheduled leg spanning multiple boards appears in each relevant list. For example, BRC–BH appears on Boards 1 and 2. The division counts that run once. The board list does not establish which controller currently has the train. Unmatched legs stay in Division. Of 1,627 public legs, 1,568 have a mapped direction and 438 span multiple boards. The other 59 have unassigned direction. Route mapping needs local acceptance.

## Train colours

- Pink covers Rajdhani, Shatabdi, Vande Bharat and Tejas, including the TEJ category. The public source also labels Jan Shatabdi as Shatabdi.
- Red covers Mail/Express, Superfast, Holiday, TOD, Specials, Garib Rath and Amrit Bharat. Duronto defaults to this group if supplied.
- Blue covers Passenger, MEMU, DEMU and EMU. Unknown classifications remain grey.

These are visual groups, not maximum speeds or precedence instructions. The snapshot contains 12 pink, 298 red and 83 blue services.

## Interpreting reports

**Check** requests one dated train report. The last reported event, provider timetable, actual time, signed minutes and report update time appear together. The clock is IST. A plus sign indicates late running. Replay disables requests. Reports are unofficial, with no automatic polling. A fresh report can still describe an earlier event. **AVG** shows the last matched completed interval within 30 minutes where a distance check exists. Instantaneous speed is unavailable.

The coaches column shows a listed formation if present in the local snapshot or a fresh matching Loko station report. To request a station report, open Arrival & departure boards and choose Check live station. Missing or conflicting formations cannot confirm the actual consist.

## Maintenance blocks

The optional local register is a display aid. No block source is connected by default. Expand **Maintenance blocks** to download the header template, then choose a plain CSV file. Use one row per entry, with no commas inside fields. Use a board number 1–4, station codes, UP/DOWN/BOTH, start and end in YYYY-MM-DD HH:MM IST format, supplied status and reference. The app rejects invalid rows and identical duplicates. The file stays in tab memory and clears on reset or page reload. Only use data approved for this environment.

The time highlight only compares the clock with the entered interval. It can include proposed or cancelled entries. Read the supplied status and confirm the authoritative register. No block is inferred from a timetable gap. The dashboard is not an occupancy display or authority to regulate trains or grant maintenance blocks. No bunching alerts are enabled.

## Verification

45 Node tests passed. A Chromium run with simulated reports checked four boards, direction and service filters, a dated train report, replay, local register filtering and clearing, and the layout at 1366×768, 1920×1080 and 3840×2160. Existing station, performance and speed checks also passed. No live response or private register is part of the public build. Windows packaging, field acceptance and continuous monitoring remain outstanding.
