# Live train reports and current speed

Phase 1E.1 · 18 December 2026 · BRC Rail Radar

**Decision — leave current speed unavailable for all three providers.** One successful WIMT-requested response included distance and coordinates. No explicit speed or velocity field was found in its nested keys. A distance of unknown meaning, station coordinates and a report update time cannot establish instantaneous speed. The train profile's maximum speed is a different quantity.

## Scope and evidence

The [Loko v1 reference](https://loko.devh.in/docs) describes POST `/api/v1/train/live/status`, three data sources and an approximate one-minute cache. Its example uses `wimt`. It does not supply a complete response contract, speed provenance or a guaranteed refresh interval. The public client on revision `207be2a` made one user-initiated lookup on 18 December. The response was HTTP 200. Only field names and format observations were recorded. A fallback marker exists, so the requested provider alone cannot prove the underlying origin.

| Capability | WIMT requested | Ixigo | RedBus |
|---|---|---|---|
| Provider named in documentation | Yes | Yes | Yes |
| Identifier and payload tested here | wimt, one response | Unverified | Unverified |
| Report date, current station, next point | Keys present | Unknown | Unknown |
| Station arrival, departure and delay | Keys present | Unknown | Unknown |
| Station stop and platform data | Keys present | Unknown | Unknown |
| Coordinates and distance | Keys present, semantics unverified | Unknown | Unknown |
| Explicit speed with measurement timestamp and units | None identified in sample | Unknown | Unknown |
| Enable current speed | No | No | No |

Unknown means no independent observation. Ixigo and RedBus are not available as explicit selections in this client. Do not guess provider identifiers or send extra requests on a user's behalf. No raw responses, journey identifiers, private timetables or user location data are included here.

## Field inventory

Paths are relative to the response object or its data wrapper. Station paths below refer to one element of `days_schedule[]`. A key appearing in a response does not guarantee a non-null value at every station.

| Scope | Observed keys | Use or limitation |
|---|---|---|
| Run | `start_date`, `train_name`, `train_type`, `source_station`, `destination_station` | The requested number supplies identity when the body omits it. Validate any returned number and date. |
| Run | `lastUpdateIsoDate`, `lastUpdated`, `fallback_source` | Use the ISO report stamp for age. A cache hit does not refresh the observation. |
| Run | `curStn`, `pitstop_next_to_curstn`, `eta`, `departed`, `departedCurStn`, `delay`, `running_status`, `running status` | Status hints. Do not convert them to actual passes, cancellation codes or instantaneous speeds without a contract. |
| Run and station | `lat`, `lng`, `distance` | Reference point, accuracy, units and measurement time not confirmed. Do not infer moving GPS fixes. |
| Station | `station_code`, `sno`, `gtfs_sno`, `stops`, `curStn`, `departed`, `source`, `updated_at` | A stop flag does not establish an observed non-stop pass. Keep repeated visits distinct. |
| Station | `sch_arrival_tm`, `sch_departure_tm`, `actual_arrival_tm`, `actual_departure_tm` | Ten-digit values in the inspected row are consistent with epoch seconds. Parser accepts seconds and milliseconds. Display in IST. Exclude flagged estimates and future events. |
| Station | `delay_in_arrival`, `delay_in_departure`, `platform`, `platform_info` | Current client interprets delay as minutes. Independently check against matching scheduled and reported times before using a new source. |
| Station | `non_agg_arrival_tm`, `non_agg_departure_tm` | Semantics unverified. Each of the six timing fields also has corresponding date and time string fields. Do not count those as extra observations. |

Parser-only compatibility fields absent from this sample include `train_number`, `modified_at`, `cancelled`, `is_cancelled`, `status`, station `stationCode` and station `eta`. Cancellation, a real midnight crossing and a confirmed stationary GPS observation have not been independently validated. A report timestamp can be newer than its last actual event.

## Reliability changes and checks

- The request cache, in-flight requests, returned reports and display use provider, number, origin day and variant. The upstream request itself has no variant parameter. Ambiguous matches still require review.
- Verify identity before caching. Ignore late results after navigation. Keep manual date selection out of the active run's timing comparison. Pick the newest valid observed event by timestamp. Reject a departure earlier than its paired arrival.
- Preserve one request per user action, 60-second cache, three-second client spacing, 12-second timeout and 429 backoff. No unattended polling. The 30-minute report age limit does not qualify a speed reading as current.
- Run `node --test live.test.mjs sim.test.mjs dashboard.test.mjs provider-audit.test.mjs`. All 26 tests passed locally. Chromium checks with synthetic responses verified a 12-minute delay, replay isolation, delayed response after selection change, same-run cache reuse and previous/next-day navigation.

## Next decisions

1. Confirm identifiers, units, fallback reporting and the distinction between station and train coordinates with Loko. Validate each additional provider through separately selected, permitted checks. Compare an in-motion observation, a halt and a midnight crossing. Use synthetic fixtures for regressions.
2. Only enable current speed if a measured value, units, observation timestamp, origin, matching run and validated freshness rule are available. Show GPS only with explicit GPS provenance. Unknown is an em dash, never zero.
3. Proceed independently to Phase 1E.2 for last-section AVG. Require verified rail distance and two chronological observed events on the same run and route. Suppress ambiguous visits, ETA and incomplete intervals. Label AVG separately from schedule and maximum speed.
