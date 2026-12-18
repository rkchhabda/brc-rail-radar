# Supervisor view · Vadodara Division

## Four control boards

[Open the four-board display](https://rkchhabda.github.io/brc-rail-radar/?view=boards) or choose **Four control boards** on the map. Windows users can select **Four control boards (full screen)** in the launcher or run `BRCRailRadar.exe --boards`. Press Alt+F4 to close the Windows display.

- The four panels show ST, BRC, GER and GDA together. Each has separate UP and DOWN lists. Unassigned trains appear separately when present. The direction and service selectors apply across all four panels.
- **Cycle lists** moves through longer lists every 12 seconds without making network requests. The direct link and Windows boards shortcut enable it initially. A list pauses while hovered or focused. Use the checkbox for manual scrolling. Narrow screens stack the boards.
- **Leg · TT end** shows the scheduled leg and its end time in IST. **Check** requests an unofficial report for that dated train and updates all matching boards. There is no background polling. Without a report the timetable remains visible and actual fields stay blank.
- **Last event**, **TT**, **Actual** and **Δ min** compare the same event when a unique timetable match exists. RT means on time, positive is late and negative is early. A recent report can contain an older event. Hover over the event for the update time. **AVG** is the latest supported interval average in km/h, not instantaneous speed.
- Choose the board heading for details, including listed formation. Choose a train number for its map details. **Division** counts a through train once. Board counts overlap.

## Individual boards

Open **Supervisor view** above the station boards. Select Division or one board. UP and DOWN have independent scrolling lists. Use the direction selector for a single list. The train group selector applies to this view. Select a coloured train number to return to its details. The public timetable determines which trains appear. A delayed train outside its scheduled interval can be missing.

| Board | Dashboard coverage | Scheduled legs touching board |
|---|---|---:|
| 1 · ST | ST–MYG, BH–DGFJ | 421 |
| 2 · BRC | MYG–VS–BRC–BJW, BRC–PIO, BJW–CYI bypass | 578 |
| 3 · GER | BJW–GER, VDA–KTNA, ANND–CBY, ND–MDSA, KBRV–VTL | 707 |
| 4 · GDA | PIO–GDA, GDA–ANND, VS–PRTN–DB–CTD–TDRD, DB–EKNR, MYG–DB | 414 |

These are dashboard groupings. Counts refer to the entire bundled public timetable, regardless of operating day. They overlap. The 82 station codes and 393 train numbers cover only part of the network. ST, GER, DGFJ, MDSA, KBRV, VTL, EKNR and TDRD have no timing points in this snapshot. The direct MYG–DB branch has no timed leg. A gap in coverage says nothing about actual traffic. AKV–RAJ and MYGL–MKRL are outside the active dashboard.

BRC–VS belongs to BRC Board and VS–PRTN to GDA Board. When a train runs through without a separate VS event, the dashboard shows both boards in travel order. It does not estimate the handover time. The BJW–CYI bypass belongs to BRC Board. Direction stays unassigned for through ANND–CYI movements.

The public snapshot does not include every terminal or passing station. Ordered paths follow timetable directions. A scheduled leg spanning multiple boards appears in each relevant list. For example, BRC–BH appears on Boards 1 and 2. The division counts that run once. The board list does not establish which controller currently has the train. All 1,627 scheduled legs now have board coverage. 491 cross board boundaries. The Division total counts each service once.

### Track and direction

The schematic draws two tracks on ST–BRC–GER, BRC–GDA and ANND–GDA. The order shown is DOWN. Reverse movement is UP. Other mapped sections, including BJW–CYI, use one track. For a single-line leg the final digit of the train number gives UP for even and DOWN for odd. The marker arrow follows travel, independently of the train number.

The public timetable contains 1,206 double-line legs with one direction and 368 single-line legs. Without reports, 53 legs remain direction-unassigned. These include 45 through legs in the last three rows below and eight via VS. For the eight, the latest matched departure or non-stop pass on the leg identifies the onward section. Both the observation and the report must be no older than 30 minutes. An arrival at a stop, a duplicate station match or a simulated position alone cannot confirm a change. The scheduled marker stays an estimate. Both boards remain listed for through movements.

### Board and direction review · 19 December

| Previously unassigned legs | Count | Boards in the stated direction |
|---|---:|---|
| VDA–BO–BCHN–KTNA and reverse | 6 | 3 |
| BRC–PRTN and reverse via VS | 6 | 2 → 4 |
| BH–PRTN and reverse via MYG and VS | 2 | 1 → 2 → 4 |
| ANND–CYI and reverse via BJW | 39 | 3 → 2 |
| ND–CYI and reverse via ANND and BJW | 4 | 3 → 2 |
| ND–GDA and reverse via the Anand route | 2 | 3 → 4 |

The reverse journey reverses the board order. The Kathana and Pratapnagar assignments reflect the supervisor's instructions. The through routes use the intermediate locations on the public snapshot paths. These are route labels, not observed station passes. In particular, a boundary does not imply a stop.

The last three rows contain 45 legs without a single direction. The division total includes them. Use **Direction unassigned** to see them separately. The header shows **Dir. unset** for the active subset. **No board** is a different count. No automatic direction change is inferred.

## Train colours

- Pink covers Rajdhani, Shatabdi, Vande Bharat and Tejas, including the TEJ category. The public source also labels Jan Shatabdi as Shatabdi.
- Red covers Mail/Express, Superfast, Holiday, TOD, Specials, Garib Rath and Amrit Bharat. Duronto defaults to this group if supplied.
- Blue covers Passenger, MEMU, DEMU and EMU. Unknown classifications remain grey.

These are visual groups, not maximum speeds or precedence instructions. The snapshot contains 12 pink, 298 red and 83 blue services.

## Interpreting reports

**Check** requests one dated train report. The last reported event, provider timetable, actual time, signed minutes and report update time appear together. The clock is IST. A plus sign indicates late running. Replay disables requests. Reports are unofficial, with no automatic polling. A fresh report can still describe an earlier event. **AVG** shows the last matched completed interval within 30 minutes where a distance check exists. Instantaneous speed is unavailable.

The coaches column shows a listed formation if present in the local snapshot or a fresh matching Loko station report. To request a station report, open Arrival & departure boards and choose Check live station. Missing or conflicting formations cannot confirm the actual consist.

The dashboard is for supervisory information only. It does not establish track occupancy or authorise train regulation.

## Verification

The four-board browser test in `boards_acceptance.py` checks the direct link, layouts from 1280×720 through 4K, list cycling, filters, navigation, unique totals and a simulated 12-minute delay shared across BRC and GDA. 52 Node tests passed. A simulated VS departure moved 79439 from unassigned to DOWN on VS–BRC. A Chromium run with simulated reports checked four boards, direction and service filters, a dated train report, replay, and the layout at 1366×768, 1920×1080 and 3840×2160. Existing station, performance and speed checks also passed. No live response is part of the public build. Field acceptance and continuous monitoring remain outstanding.
