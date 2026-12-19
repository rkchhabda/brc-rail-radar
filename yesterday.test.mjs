// node --test yesterday.test.mjs — "Yesterday" running position, fictional fixtures only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { band, categoryGroup, entries, table, trainsIn } from './yesterday.js'

// [code, inDivision, schArr, schDep, actArr, actDep, arrDelay, depDelay]
const stop = (code, inDiv, t, arrDelay, depDelay = arrDelay) => [code, inDiv, t, t + 2, null, null, arrDelay, depDelay]
const run = (n, cat, stops, status = 'completed') => ({ n, start: '2026-12-17', name: 'TEST ' + n, cat, status, stops })
const report = runs => ({ meta: { date: '2026-12-17' }, runs })

test('bands: right time is 0 minutes late or less', () => {
  assert.equal(band(0), 'right')
  assert.equal(band(-4), 'right')
  assert.equal(band(1), 'late-10')
  assert.equal(band(10), 'late-10')
  assert.equal(band(11), 'late-30')
  assert.equal(band(30), 'late-30')
  assert.equal(band(31), 'late-31')
  assert.equal(band(null), 'no-report')
})

test('category codes map to the app colour groups', () => {
  assert.equal(categoryGroup('RAJ'), 'premium')
  assert.equal(categoryGroup('VNDB'), 'premium')
  assert.equal(categoryGroup('MEX'), 'express')
  assert.equal(categoryGroup('SUF'), 'express')
  assert.equal(categoryGroup('MEMU'), 'local')
  assert.equal(categoryGroup(''), 'unknown')
})

test('a through train is banded at its last halt on each board and in the division', () => {
  const r = report([run('19001', 'MEX', [
    stop('VAPI', 0, 300, 1),
    stop('ST', 1, 360, 2), stop('BH', 1, 420, 5),
    stop('BRC', 1, 480, 12),
    stop('ANND', 1, 540, 20), stop('GER', 1, 600, 25),
    stop('ADI', 0, 630, 26)
  ])])
  const e = entries(r)
  const st = e.find(x => x.board === 'group-1'), brc = e.find(x => x.board === 'group-2')
  const ger = e.find(x => x.board === 'group-3'), div = e.find(x => x.board === 'division')
  assert.deepEqual([st.exit, st.exitDelay, st.band, st.change], ['BH', 5, 'late-10', 3])
  assert.deepEqual([brc.exit, brc.band, brc.change], ['BRC', 'late-30', null])
  assert.deepEqual([ger.entry, ger.exit, ger.band, ger.change], ['ANND', 'GER', 'late-30', 5])
  assert.deepEqual([div.entry, div.exit, div.exitDelay, div.band], ['ST', 'GER', 25, 'late-30'])
  assert.equal(div.direction, 'DOWN')
  assert.equal(e.some(x => ['VAPI', 'ADI'].includes(x.exit)), false)
})

test('no reported time at the last halt is no report, never right time', () => {
  const r = report([run('59001', 'PAS', [stop('BRC', 1, 400, 0), stop('ANND', 1, 460, null)])])
  const div = entries(r).find(x => x.board === 'division')
  assert.equal(div.band, 'no-report')
})

test('cancelled runs and halts that fall on another date are left out', () => {
  const r = report([
    run('12001', 'SHT', [stop('BRC', 1, 600, 0)], 'cancelled'),
    run('12003', 'SHT', [stop('BRC', 1, 1500, 3)])
  ])
  assert.equal(entries(r).length, 0)
})

test('a single halt in the division takes its direction from the train number', () => {
  const r = report([run('12902', 'SUF', [stop('ADI', 0, 300, 0), stop('BRC', 1, 400, 4), stop('ST', 0, 520, 6)])])
  const div = entries(r).find(x => x.board === 'division')
  assert.equal(div.direction, 'UP')
})

test('table counts, filters and the trains behind a cell', () => {
  const r = report([
    run('12951', 'RAJ', [stop('ST', 1, 100, 0), stop('BRC', 1, 200, 0)]),
    run('19002', 'MEX', [stop('BRC', 1, 300, 15), stop('ST', 1, 420, 40)]),
    run('69101', 'MEMU', [stop('BRC', 1, 500, 2), stop('ANND', 1, 560, 4)])
  ])
  const e = entries(r)
  const t = table(e)
  assert.deepEqual([t.division.total, t.division.right, t.division['late-10'], t.division['late-31']], [3, 1, 1, 1])
  assert.equal(table(e, { group: 'premium' }).division.total, 1)
  assert.equal(table(e, { direction: 'UP' }).division.total, 1)
  assert.deepEqual(trainsIn(e, '', 'late-31').map(x => x.n), ['19002'])
  assert.deepEqual(trainsIn(e, '').map(x => x.n), ['19002', '69101', '12951'])
})
