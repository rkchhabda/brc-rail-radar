# Milestone 1A results

The synthetic demonstration and limited source audit ran locally. The private PDFs and all audit evidence are outside the independent radar repository. No official timetable was activated.

| Check | Result |
| --- | --- |
| Windows tools | Node v24.15.0, npm 11.13.0, Python 3.14.4, Git 2.55.0.windows.5 |
| Upstream | Pinned 738838a53ce0d51097eedadad920371e9ac9e96f. npm ci with lifecycle scripts disabled. Initial installed suite had 90 passes and two failures because optional boundary assets were absent. After upstream checksum-verified setup:map, 93 passed, zero failed. Clean Git status. |
| BRC movement | Seven Node tests passed, covering both directions, dwell endpoints, half-minute precision, through pass, new service and IST date rollover. |
| Browser | Chromium at 1920×1080 crossed synthetic midnight. 09002 remained halted while 09001 passed Bharuch. Search, station selection, replay and wall isolation passed. Footer visibility checked after reducing vertical spacing. Private review displayed both sample tables and local crop images. |
| Network | Nine browser requests captured across the wall, operator and review flow. All targeted the loopback origin. This measures page traffic in the tested flow. |
| Local operation | Start, HTTP readiness, stop and restart passed. Final state is listening on 127.0.0.1:8765. |
| Evidence | LocalAppData/BRC-Rail-Radar contains wall.png, operator.png, browser-requests.json, manifest.json, cells.json, review.html and raster anchor evidence. |
| Out of scope | Full WTT extraction, ICMS integration, 72-hour soak and control-office commissioning were not run. |

## Source coverage

Both original files were opened read-only and SHA-256 hashed. The manifest records each hash and one-based PDF page. Part 1 has 158 pages and Part 2 has 174. Printed headers are independent of PDF indices. Page classification uses candidate terms for profile, direction, appendices, load, station facilities and infrastructure. Categories can overlap. Eighteen manifest entries had no automatic printed-page candidate. Classification and chronology require local review.

Windows OCR of separately rendered crops confirmed the Part 1 PDF pages 14, 33, 34 and 53 carry printed anchors 10, 29, 30 and 49. These bound the specified DN pilot ranges. Part 1 ends at printed 154 and Part 2 starts at printed 155. The cover raster matched edition 99 and 1 January 2026. No amendment register or superseding issue was supplied to establish current applicability.

One DN sample from Part 1 PDF page 16 and one UP sample from page 121 produced 266 and 397 nonempty candidate grid cells respectively. Low-resolution grid detection initially produced zero cells. A threefold render resolved the ruling. Each candidate has source hash, PDF and candidate printed page, row, column, bounding box, raw and whitespace-normalised text, confidence and review status. Local page images preserve headers, footer notes and continuation context. Crops and text are paired for review. All 663 cells remain unapproved. The audit does not interpret every numeric cell as a time.

The text layer flagged possible No. 98 references on Part 1 PDF pages 7 and 84 using a page-level allowance keyword. Independent raster OCR confirmed the number on page 7 only. Co-occurrence does not establish which clause it qualifies. Check the original clause, page 84 and applicable corrections with the custodian.

## Next milestone

Have the timetable custodian establish edition validity and amendment precedence. Review grid splits, train headers, continuation links, directions and half-minute values against the two source pages before expanding extraction. Preserve unresolved items under review. Proceed to versioned import, variant/origin-date identity and repeated visits only after that reconciliation. Full-screen viewing-distance and failure-recovery acceptance belong to the later control-office trial.

