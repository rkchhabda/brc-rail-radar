// Builds docs/actuals/trend.json (daily summaries and chronic losers) from the daily records.
// Run after build_yesterday.py:  node build_trend.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { buildTrend } from './trend.js'

const root = new URL('./', import.meta.url)
const dir = new URL('docs/actuals/', root)
const read = u => JSON.parse(readFileSync(u, 'utf8'))
const reports = readdirSync(dir).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().map(f => read(new URL(f, dir)))
if (!reports.length) throw Error('No daily records in docs/actuals')
const trend = buildTrend(reports, read(new URL('exit-distances.json', root)), read(new URL('board-distances.json', root)))
const out = { ...trend, source: 'pjay-in/indian-railways-delays (NTES-derived, CC BY 4.0)' }
const target = new URL('trend.json', dir)
let old = null
try { old = read(target) } catch {}
if (old && JSON.stringify(old) === JSON.stringify(out)) console.log('trend.json unchanged')
else {
  writeFileSync(target, JSON.stringify(out))
  console.log(`trend.json: ${trend.days.length} days, ${trend.chronic.length} chronic losers`)
}
