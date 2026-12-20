# Implementation decisions

Use an independent local schematic and synthetic service fixtures for 1A. The Python server binds only IPv4 loopback. Browser modules and styles load locally. Wall and operator views have independent browser state. A fixed IST offset drives second-based movement and Intl formats the persistent date and clock. Origin-external anchors model a through service. No upstream data or code is distributed with the pilot.

## Upstream architecture and rights

Reference commit 738838a53ce0d51097eedadad920371e9ac9e96f. scripts/timetable.py queries daily Parquet archives with DuckDB to infer recurring service calendars. scripts/pack.py builds static compressed local bundles. src/core/startup.ts progressively loads timetable and track chunks into the catalog and geometry stores.

catalog.ts decodes services as number, raw name, category, weekday mask, ordered stops, shifts and optional regional metadata. A stop contains station code and arrival/departure minutes. Station coordinate slots 0 and 1 feed longitude/latitude points. motion.ts checks weekday bits with Sunday at bit zero. A run uses number@day. geometry.ts accumulates lengths of matched track sequences and records missing or flagged matches. motion.ts projects distance between timed anchors, handles station dwell and can infer a passing minute. board.ts builds station arrival, departure and pass entries. MapStage.tsx connects React and MapLibre layers to route positions and mapInk.ts controls overlays and hit testing.

Keep a BRC adapter outside the packed national data. Model operating date, variant and visit sequence separately when importing real schedules. Preserve printed passes and half-minute events. Require geometry review for unmatched links.

Upstream LICENSE and NOTICE.md remain in its checkout. Original software is MIT. OSM railway geometry is ODbL, archive-derived timetable data CC BY 4.0, regional feeds have differing terms. The national boundary pack has separate non-commercial terms. Imagery has source-specific Copernicus and other credits. Inter and Manrope carry SIL OFL notices. Branding, models and photographs have separate ownership or asset-specific permissions. Map packs acquired for upstream QA stay in that reference checkout.


## Milestones 1B/1C (18 Dec 2026)

- **Proceed on provisional data** (user decision). Unverified records are labelled, never fabricated. Ambiguous allowances are excluded from movement.
- **Spread-aware extraction.** Facing timetable pages are aligned by a fitted y-transform, not treated as independent pages.
- **Running days.** WTT "Days of operation" are applied to the day of the column's first printed time. This follows 157:1 agreement with TrainRadar origin masks rotated by the TrainRadar day offset. It needs custodian confirmation.
- **Geometry.** Only TrainRadar/OSM links are drawn, composed through adjacent mapped links within 1.45× the straight distance + 4 km. No straight-line jumps on the geographical map. Schematic legs stay on one spine.
- **Plausibility guard.** Legs over 180 km/h or under 2 km/h are not animated. Stations or printed rows dominated by such legs are treated as unmatched.
- **Fallback.** TrainRadar timings are used only for trains without any WTT leg, inside the division, labelled and switchable.
- **UI technology.** Plain ES modules and SVG instead of React/TypeScript and MapLibre, to avoid a build step, npm dependencies and external tiles. The engine (`sim.js`) is separate for later reuse.
- **Basemap.** TrainRadar rail lines (ODbL) and Natural Earth land (public domain) only. Survey of India and state outlines are not used.

- **Live reports (user decision, 18 Dec 2026).** Click-to-check via Loko, as TrainRadar does. Browser-side and person-initiated only, cached for 60 s, spaced 3 s, no polling, no server calls. This follows Loko's terms. Reports are shown beside the schedule and are never merged into it. The loopback-only network rule now has this single exception. Automatic updates would need Loko server-side access or ICMS.

- **NTES delays on the public site (user decision, 20 Dec 2026).** The site reads `https://brc-rail-radar.duckdns.org/api/trains`, our own backend, every 30 s while the page is visible (was 90 s; changed 20 Dec 2026 at the user's request). The new map mode **Live (NTES delay)**, the default on the site, draws each train where the timetable had it that many minutes ago. Trains without NTES data, and every train when the backend is down, follow the timetable. This replaces "scheduled markers never move" for this mode only; **Scheduled** still shows the plain timetable. The Windows program is unchanged and makes no unasked connection.
