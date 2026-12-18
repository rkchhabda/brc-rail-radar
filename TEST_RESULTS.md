# Test Results

## Automated

- JavaScript syntax: passed for `app.js`, `live-manager.js` and `network-config.js`
- Existing Node movement/live tests: 16/16 passed
- Live classification cases: added for 0, 1, 10, 11, 30, 31 and missing/cancelled reports
- Zero-length schematic path guard: added

## Browser

- Desktop-style server launched on `http://127.0.0.1:8766`
- Snapshot loading verified: 97 stations and 7305 legs
- Schematic mode verified: 97 pins and 478 track paths in the 1366×768 browser pass
- 26 active train markers rendered at the sample instant
- Running status dashboard rendered with division reconciliation

## Limitations

- The private development SQLite database was absent; verification used the existing authorised executable snapshot.
- Public GitHub Pages regeneration was refused because the bundled release snapshot is WTT-derived and not marked `mode: open`.
