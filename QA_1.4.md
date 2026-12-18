# Rail Radar 1.4.0 · Navigation and display QA

19 December 2026 · Public timetable pilot

## Reproduced and corrected

| Path | Finding | Retest |
|---|---|---|
| ST filter → Four control boards → GDA → 12996 | The filtered map incorrectly showed the service as inactive. | The conflicting filters clear with a notice. The active GDA–BRC leg is shown. |
| Sidebar → Four control boards | The collapse control intercepted clicks near the right edge. | A dedicated heading separates the toggle from its neighbour. |
| Station and train links | All search targets existed, but links shared the same fragment and lost their destination when opened separately. | Record links now carry the station code or train number. The station event click also passes its origin day. |
| Crowded boards | Some rows were partially visible at rest. | The direction lists use complete rows where possible and indicate scrollable content. |
| Small screens | Four-board rows required sideways scrolling. | Compact rows fit a 390 px viewport. Wide detail tables retain a pinned first column. |

## Coverage and scope

- The navigation suite used 18 December 2026 at 07:19 IST for repeatability. It enumerated 82 station and 393 train search records and validated 1,935 generated link destinations against the corresponding lists. Link counts vary with time. The test followed representative journeys and direct links.
- Both the static site and the local desktop server passed the navigation suite. The tests cover map selectors, section and direction filters, full screen, replay, sidebar controls, zoom controls, all 35 status cells, four station tabs with three time windows and four event filters, section performance, history station selection, individual boards and the four-board view.
- 57 automated tests passed. The existing browser suite checked 72 map layout combinations. The four-board tests included 1280×720, 1366×768, 1920×1080 and 3840×2160. The reduced-motion setting disables decorative transitions. Train position movement still follows the selected mode.
- Browser tests used synthetic provider responses or blocked requests. No live-provider uptime, individual third-party response accuracy, physical device endurance or operational approval is implied.
- Use Playwright with Chromium and run `python navigation_acceptance.py URL` against the bundled public snapshot. The optional ACCEPT_BROWSER and ACCEPT_PROXY environment variables select the executable and proxy. Run the other regression suites separately.

The Windows package is unsigned. A target-PC endurance trial and an authorised live source remain pending.
