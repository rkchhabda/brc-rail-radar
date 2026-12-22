// node --test modules-parse.test.mjs — every front-end module parses as an ES module.
// The browser files are never imported by other tests, so a duplicate declaration or a syntax
// error in app.js would otherwise only show up in the browser.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const FILES = ['app.js', 'sim.js', 'live.js', 'live-manager.js', 'network-config.js', 'yesterday.js', 'board-loss.js', 'daily-report.js', 'trend.js', 'pf-chart.js', 'station.js', 'live-monitor.js', 'ntes-live.js','delay-trail.js','live-day.js', 'allowances.js', 'nlt.js']

for (const f of FILES) {
  test(`${f} parses as an ES module`, () => {
    const src = readFileSync(new URL('./' + f, import.meta.url), 'utf8')
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
  })
}
