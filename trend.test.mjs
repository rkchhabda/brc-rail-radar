// node --test trend.test.mjs — 30-day trend, chronic losers, train history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { daySummary, chronicLosers, buildTrend, trainHistory, CHRONIC_DAYS } from './trend.js'
import { entries, table, punctualityEntries, punctuality } from './yesterday.js'
import { boardLoss, boardTable, context, LOSS_THRESHOLD } from './board-loss.js'

const read = u => JSON.parse(readFileSync(u, 'utf8'))
const exitD = read(new URL('./exit-distances.json', import.meta.url))
const boardD = read(new URL('./board-distances.json', import.meta.url))
const ctx = context(boardD, exitD)
const dir = new URL('./docs/actuals/', import.meta.url)
const fixture17 = JSON.parse(readFileSync(new URL('./test-fixtures/actuals-2026-12-17.json', import.meta.url), 'utf8')) // frozen copy: docs/actuals changes daily
const reports = readdirSync(dir).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().map(f => read(new URL(f, dir)))

test('each day summary equals the Yesterday view figures for that date', () => {
  assert.ok(reports.length >= 10)
  for (const r of reports) {
    const s = daySummary(r, exitD, ctx)
    const bands = table(entries(r)), loss = boardTable(boardLoss(r, ctx)), p = punctuality(punctualityEntries(r, exitD))
    assert.equal(s.date, r.meta.date)
    assert.equal(s.division.total, bands.division.total)
    assert.equal(s.division.right, bands.division.right)
    assert.equal(s.division.valid, bands.division.total - bands.division['no-report'])
    assert.equal(s.division.losing, loss.division.losing)
    assert.ok(Math.abs(s.division.net - loss.division.net) <= 0.05)
    assert.deepEqual([s.exit.right, s.exit.valid, s.start.right, s.start.valid], [p.exit.right, p.exit.valid, p.start.right, p.start.valid])
    for (const b of bands.boards) assert.equal(s.boards[b.id].right, b.right)
  }
})

test('17 Dec matches the daily report', () => {
  const s = daySummary(fixture17, exitD, ctx)
  assert.deepEqual([s.division.total, s.division.right, s.division.valid], [256, 89, 244])
  assert.deepEqual([s.exit.right, s.exit.valid, s.start.right, s.start.valid], [101, 228, 69, 88])
})

test('chronic losers: distinct days, threshold, minimum days, boards only, order', () => {
  const row = (n, board, net) => ({ n, name: 'T' + n, cat: 'MEX', group: 'express', board, net })
  const days = d => `2026-12-${String(d).padStart(2, '0')}`
  const lists = []
  for (let d = 1; d <= 6; d++) lists.push({ date: days(d), list: [row('11111', 'group-1', 6), row('11111', 'division', 9), row('22222', 'group-2', d <= 5 ? 7 : 1)] })
  lists.push({ date: days(6), list: [row('11111', 'group-1', 6)] }) // same date again: counted once
  for (let d = 1; d <= 4; d++) lists.push({ date: days(d), list: [row('33333', 'group-3', 20)] })
  const c = chronicLosers(lists)
  assert.deepEqual(c.map(x => [x.n, x.board, x.days]), [['11111', 'group-1', 6], ['22222', 'group-2', 5]])
  assert.equal(c[1].net, 35)
  assert.equal(chronicLosers(lists, { minDays: 4 }).some(x => x.n === '33333'), true)
  assert.equal(chronicLosers(lists, { threshold: 8 }).length, 0)
  assert.equal(CHRONIC_DAYS, 5)
  assert.equal(LOSS_THRESHOLD, 5)
})

test('buildTrend sorts days and lists every board', () => {
  const t = buildTrend([...reports].reverse(), exitD, boardD)
  assert.deepEqual(t.days.map(d => d.date), reports.map(r => r.meta.date))
  assert.equal(t.boards.length, 4)
  assert.ok(t.chronic.every(c => c.days >= CHRONIC_DAYS))
})

test('train history: one row per run, boards add up to the division change', () => {
  const h = trainHistory(reports, '12934', exitD, ctx)
  assert.ok(h.length >= 10)
  assert.equal(new Set(h.map(r => r.start)).size, h.length)
  const d17 = trainHistory([fixture17], '12934', exitD, ctx).find(r => r.start === '2026-12-17')
  assert.ok(Math.abs(d17.boards['group-3'] - 0.2) <= 0.5 && Math.abs(d17.boards['group-2'] - 2.5) <= 0.5 && Math.abs(d17.boards['group-1'] - 4.3) <= 0.5)
  assert.equal(d17.division, 7)
  for (const r of h) if (r.status !== 'cancelled' && !r.notAttributed && r.division !== null) {
    const sum = Object.values(r.boards).reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(sum - r.division) <= 0.2, `${r.start}: ${sum} vs ${r.division}`)
  }
})

test('train history keeps a run that spans two report dates once, and shows cancelled runs', () => {
  const stop = (code, inDiv, t, d) => [code, inDiv, t, t + 2, null, null, d, d]
  const run = (start, status = 'completed') => ({ n: '19001', start, name: 'TEST', cat: 'MEX', status, stops: [stop('BRC', 1, 1400, 3), stop('ANND', 1, 1450, 5)] })
  const rep = (date, runs) => ({ meta: { date }, runs })
  const h = trainHistory([rep('2026-12-02', [run('2026-12-01')]), rep('2026-12-01', [run('2026-12-01')]), rep('2026-12-03', [run('2026-12-03', 'cancelled')])], '19001', {}, context({}, {}))
  assert.deepEqual(h.map(r => [r.start, r.status]), [['2026-12-01', 'completed'], ['2026-12-03', 'cancelled']])
  assert.deepEqual(h[0].halts.map(x => x.code), ['BRC', 'ANND'])
  assert.equal(h[1].division, null)
})
