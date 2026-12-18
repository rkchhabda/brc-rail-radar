# Station boards · 18 December 2026

Open **Arrival & departure boards** in the sidebar or choose a station on the map. Select Vadodara (BRC), Bharuch (BH), Anand (ANND) or Godhra (GDA). Each board includes the previous hour and the next one, three or six hours. The timetable covers all sections regardless of map filters. Use the event selector for arrivals, departures or passes.

**Check live station** requests the selected station and window from [Loko](https://loko.devh.in/docs). The display updates its clock and timetable locally. It never polls Loko. A repeat check within a minute reuses the result. Requests are spaced by at least three seconds. After 30 minutes the report is marked stale and its times are hidden. Replay uses only scheduled times.

- TT is the public timetable. Actual requires a completed event flag and a time no later than the report and current clock. Expected shows a future time for an explicitly incomplete event. Δ compares actual with TT in minutes. PF is the reported platform. Report shows the provider update in IST. Day offsets are relative to the displayed date.
- Coverage counts displayed timetable events with actual or expected times. The board may omit services outside the mapped timetable or events whose train, origin date, station or scheduled time fails to match. A blank is not confirmation of punctuality.
- Select a train number to open the corresponding origin date and check an individual train. Its fresh matching observations can also supply the board. Intermediate points reported between known stations appear in the train report. The four public stations have no explicit pass rows in this snapshot. No pass is inferred from map geometry.
- This is an unofficial public information display. It does not establish block occupancy or authority for train control.

## Verification

An on-demand Anand lookup supplied the field structure and 93 train records. A Godhra check at 20:00 IST matched actual or expected times for seven of eight displayed events. These counts apply only to the sample window. No provider payloads were saved to the repository. Vadodara and Bharuch were checked with the public timetable, without additional provider requests.

All 36 Node tests passed. Browser checks used simulated responses for the arrival, prediction, failure and cache paths. The four station tabs, event filters, dated navigation and timetable-only replay were exercised. Windows packaging and continuous operation testing remain pending. Next, compare the separate station schedule and non-stop train schedule sources against the snapshot before expanding coverage.
