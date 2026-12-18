# Live Data Integration

The existing Loko/WIMT request implementation remains the provider adapter. `live-manager.js` adds a reusable cache/report adapter around `requestLive()` and `readLive()`.

## Preserved Behaviour

- 60-second cache
- 3-second minimum request spacing
- 12-second timeout
- 5-digit train-number validation
- Run-date and train identity validation
- Observed-event filtering
- Stale-report detection
- HTTP 429 handling

## Refresh Capability

Automatic background refresh is not enabled. The application retains the permitted manual refresh workflow. "Refresh visible reports" requests the visible train set in sequence and remains subject to provider limits.

## Safety

Live reports never replace or rewrite timetable legs. They are used for report status, dashboard classification and display badges only.
