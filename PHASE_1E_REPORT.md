# Phase 1E.5 · Supervisor pilot acceptance · 18 December 2026

**Decision** — Ready for supervised evaluation with the public timetable. Continuous live monitoring and operational commissioning remain pending. No maintenance register or bunching alert is enabled.

## Results

| Check | Result |
|---|---|
| Public snapshot | Open mode, TrainRadar revision 738838a53ce0d51097eedadad920371e9ac9e96f. 393 trains, 82 stations and 1,627 public legs. No private facility rows. |
| Unit suite | 46 passed. Includes midnight, repeated visits, timeouts, HTTP 429, absence of documented speed, stale, estimated and cancelled data, run identity, 90 km/h interval and seven minutes recovered. |
| Browser layout | 29 active services at 07:19 IST. Both maps × three label modes × four panel combinations × 1366×768, 1920×1080 and 3840×2160. The previous build failed 64 of 72 configurations. All 72 passed after the fix. |
| Navigation and failure recovery | Checked four board filters, TOTAL against plotted trains, station → train → station navigation, an intercepted network failure, replay isolation and wall startup. No unsolicited provider requests during the check. Simulated IST midnight rollover also passed. |
| Local hosts | Both desktop.py and serve.py loaded a temporary public database in Chromium and opened the four-board selector. Both now serve the two previously missing JavaScript modules. |
| Windows | The public pilot build was exercised on a GitHub Windows runner in Microsoft Edge. It started its loopback server and opened Supervisor view. The standalone desktop menu opened on Windows. See the [Windows pilot build](https://github.com/rkchhabda/brc-rail-radar/actions/runs/50335928112). |

Labels now use measured widths and reserve space on screen. They can move away from the projected point. The arrow and connecting line indicate the plotted point. The automated layout check counts overlapping train rectangles and intersections with the map boundary or dashboard at the specified instant. It cannot establish readability under every day's traffic, map zoom or wall viewing distance.

## Reproduce

- Run `node --test *.test.mjs` on Node 22 or later. Run `python -c "import public_windows; public_windows.verify()"` to check public snapshot flags and asset parity.
- With Python Playwright and Chromium installed, serve docs on loopback with `python -m http.server 8881 --bind 127.0.0.1 --directory docs`. Run `python acceptance.py http://127.0.0.1:8881/` in another terminal. The fixture expects the current snapshot. Live endpoints are intercepted.
- On Windows with PyInstaller 6 installed, `python public_windows.py` builds the public executable and SHA256.txt in the sibling public-release folder. The public package embeds docs/snapshot.json. Existing local databases or added feeds can still change the runtime display. Test with a clean BRC_DATA_DIR. Do not publish local data files.
- The previous public site is preserved in [revision 9ca2a36](https://github.com/rkchhabda/brc-rail-radar/tree/9ca2a3618d28a16569e6d99621940b26a56dea0a). Restore its docs directory in a new commit for web rollback.

## Outstanding before acceptance

- Only the existing WIMT-requested route through Loko is enabled. Provider switching and a measured instantaneous speed, including a confirmed zero, cannot be accepted without a documented data contract. Live requests remain manual. A scheduled leg can cross multiple boards.
- Reconcile the 59 unassigned legs and missing intermediate timings. Verify the station schedule and non-stop coverage. Confirm formation, direction and board ownership with division staff.
- Validate the unsigned executable, 4K readability, recovery after interruptions and midnight rollover during a 72-hour test on the target PC. Wall startup alone does not meet that requirement. No unattended provider polling was added.

## Windows 1.1.0 pilot

Extract the ZIP and launch BRCRailRadar.exe. Select **Open Rail Radar (window)** for Supervisor view or **Wall display** for the full-screen map. Alt+F4 closes the wall display. The executable is unsigned. Its SHA-256 is `f789694b64575f8f6ebf566fe82ddbde1a897dac15cab5e637040bbfb2f96c27`. The [build artifact](https://github.com/rkchhabda/brc-rail-radar/actions/runs/50335928112/artifacts/17243768098) is subject to GitHub retention.
