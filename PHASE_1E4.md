# Section performance and delay history · 18 December 2026

Open **Section performance** in the sidebar. Division covers all active scheduled runs across all map filters. Select one of four sections or Unassigned. Use the basis selector to group by current scheduled leg or the last completed observed interval. Shared routes appear in multiple groups. Division counts a train number, origin date and timetable variant only once.

- **No report ↗** opens train details. Check the train report and reopen performance. Station boards and history requests do not create observed train movements.
- **Matched** counts runs with a comparable reported interval. Elapsed time is arrival minus preceding departure. Lost and gained minutes are summed separately. Recovery is the decrease in nonnegative delay. Added delay is the increase. Only the last matched interval of each active service contributes. These are sample totals, not full-shift statistics.
- **Station detention** lists completed matched stops on these runs, largest excess first. Excess is observed dwell less scheduled dwell, floored at zero. A missing measurement remains blank. The stop may be outside the current section.
- **Unassigned** includes long legs whose endpoints do not fit a single configured corridor. In observed mode it includes services with no matched interval. The app does not infer a train's current section from a previous stop.
- **Check delay history** requests one month for the selected public train from [Loko](https://loko.devh.in/docs). Select a mapped station to see daily bars, sample size, actual date range, peak, mean and delay bands. Expand Daily values for precise readings. These are station-level provider delays. The provider does not establish whether each value refers to arrival or departure. Zero is retained. Missing, negative, duplicated, future, malformed or over-1,440-minute samples are excluded. Results are cached in memory for up to 24 hours. No background requests. Replay disables live and history requests.

## Timetable comparison

A local extraction processed 158 and 174 pages in the two 2026 timetable parts. Station identification was restricted to exact code or name matches. Only durations reproduced by the public snapshot were retained. Of 1,627 public legs, 253 matched a running duration. There were 550 matching dwell durations. Together these covered 239 train numbers. These counts can overlap. A tick means a duration matched, not that the absolute timetable, service calendar, amendment sequence or actual event was verified. Only one paired departure and arrival and six paired halt times matched exactly under the same-column comparison. Unreadable pages and conflicting durations are omitted.

Run `python check_durations.py PART1.pdf PART2.pdf` locally with PyMuPDF installed to reproduce the public sets at the end of sim.js. The script compares departure and later arrival within the same train column, or arrival and departure at one stop, accounting for midnight. Public train numbers, endpoints and durations are the only values emitted. No PDFs, extracted cells, private operational allowances or provider response files are included. Public clock times remain unchanged.

## Checks and boundaries

A user-directed lookup for 12655 returned dated records across 30 dates with varying station coverage. The combined train history included station series, so a separate station request was unnecessary. The dashboard uses the returned samples only. No official operational use is implied.

40 Node tests passed. Browser checks used simulated train and history responses for the four groups, both grouping options, unassigned runs, division totals, excess dwell, dated charts, cache reuse and replay. Windows packaging, long-duration testing and the separate Phase 1E.3 non-stop source comparison remain open.
