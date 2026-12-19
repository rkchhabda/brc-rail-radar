// node validate_exit_estimates.mjs [--json] [--markdown]
//
// Checks the division-exit estimate against trains whose exit delay was actually reported.
// For every run in docs/actuals that leaves the division with a halt at ST, GER or GDA and a
// reported delay there, the exit halt is removed and exitPoint() estimates the delay from the
// last halt before and the first halt after it, exactly as for a train that runs through.
// Error = estimate − reported delay (minutes; plus means the estimate is later than reported).
// The halt before the exit must be inside the division (as for a real estimate); runs whose only
// halt inside is the exit (they touch the boundary) are counted apart as 'no halt inside before'.
// A run that appears in several daily files is taken once, from the latest file holding it.
import { readFileSync, readdirSync } from 'node:fs'
import { exitPoint, EXITS } from './yesterday.js'

const dir = new URL('./docs/actuals/', import.meta.url)
const distances = JSON.parse(readFileSync(new URL('./exit-distances.json', import.meta.url), 'utf8'))
const stopDelay = s => Number.isFinite(s[7]) ? s[7] : Number.isFinite(s[6]) ? s[6] : null

export function cases(reports) {
  const runs = new Map()
  for (const r of reports) for (const run of r.runs || []) {
    if (run.status !== 'cancelled' && Array.isArray(run.stops)) runs.set(`${run.n}|${run.start}`, { run, date: r.meta.date })
  }
  const out = []
  for (const { run, date } of runs.values()) {
    const stops = run.stops
    const idx = stops.reduce((a, s, i) => (s[1] ? i : a), -1)
    const exit = stops[idx], next = stops[idx + 1]
    if (idx < 1 || !next || !EXITS.includes(exit[0])) continue // needs a halt before and after the exit
    const reported = stopDelay(exit)
    if (reported === null) continue
    const base = { n: run.n, start: run.start, date, exit: exit[0], via: `${stops[idx - 1][0]}→${next[0]}`, reported }
    if (!stops[idx - 1][1]) { out.push({ ...base, estimate: null, error: null, reason: 'no halt inside before' }); continue }
    const without = { ...run, stops: [...stops.slice(0, idx), ...stops.slice(idx + 1)] }
    const x = exitPoint(without, distances)
    const ok = x && x.kind === 'estimated' && x.exit === exit[0]
    out.push({ ...base,
      estimate: ok ? x.delay : null, error: ok ? x.delay - reported : null, reason: ok ? 'estimated' : (x?.kind || 'none') })
  }
  return out
}

const median = v => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

export function summary(list) {
  const rows = {}
  for (const x of [...EXITS, 'ALL']) {
    const all = list.filter(c => x === 'ALL' || c.exit === x), est = all.filter(c => c.error !== null)
    const errors = est.map(c => c.error), abs = errors.map(Math.abs)
    const reasons = {}
    for (const c of all) if (c.error === null) reasons[c.reason] = (reasons[c.reason] || 0) + 1
    rows[x] = { halts: all.length, estimated: est.length, medianError: median(errors), medianAbsError: median(abs),
      within5: est.length ? abs.filter(e => e <= 5).length / est.length : null, notEstimable: reasons }
  }
  return rows
}

if (process.argv[1]?.endsWith('validate_exit_estimates.mjs')) {
  const files = readdirSync(dir).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort()
  const reports = files.map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))
  const list = cases(reports), s = summary(list)
  const pct = v => v === null ? '—' : (100 * v).toFixed(1) + '%'
  const num = v => v === null ? '—' : (v > 0 ? '+' : '') + v
  if (process.argv.includes('--json')) console.log(JSON.stringify({ files: [files[0], files.at(-1)], summary: s, cases: list }, null, 1))
  else {
    console.log(`Exit-estimate validation · docs/actuals ${files[0].slice(0, 10)} to ${files.at(-1).slice(0, 10)} (${files.length} daily files)\n`)
    console.log('| Exit | Halts with reported delay | Estimable | Median error | Median absolute error | Within ±5 min | Not estimable |')
    console.log('|---|---|---|---|---|---|---|')
    for (const [x, r] of Object.entries(s))
      console.log(`| ${x} | ${r.halts} | ${r.estimated} | ${num(r.medianError)} min | ${r.medianAbsError ?? '—'} min | ${pct(r.within5)} | ${Object.entries(r.notEstimable).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} |`)
    const worst = Math.max(...EXITS.map(x => s[x].medianAbsError ?? 0))
    console.log(`\nLargest median absolute error at any exit: ${worst} min → estimated exits ${worst > 5 ? 'kept OUT of' : 'included in'} the headline Exit RT (threshold 5 min).`)
  }
}
