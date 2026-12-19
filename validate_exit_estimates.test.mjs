// node --test validate_exit_estimates.test.mjs — the validation removes the exit halt and re-estimates it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cases, summary } from './validate_exit_estimates.mjs'

// [code, inDivision, schArr, schDep, actArr, actDep, arrDelay, depDelay]; fictional runs on real distances
// (exit-distances.json: BH→ST 58.9 km, ST→UDN 4 km).
const at = (code, inDiv, arr, dep, arrDelay, depDelay = arrDelay) => [code, inDiv, arr, dep, null, null, arrDelay, depDelay]
const rep = (date, runs) => ({ meta: { date }, runs })

test('an exit halt with a reported delay is re-estimated without it', () => {
  const run = { n: '19001', start: '2026-12-17', status: 'completed',
    stops: [at('BH', 1, 595, 600, 0), at('ST', 1, 650, 655, 9, 10), at('UDN', 0, 660, 661, 12)] }
  const [c] = cases([rep('2026-12-17', [run])])
  // 0 + 12 × 58.9 / 62.9 = 11.2 → 11, reported 10 (departure)
  assert.deepEqual([c.exit, c.via, c.reported, c.estimate, c.error], ['ST', 'BH→UDN', 10, 11, 1])
  const s = summary([c])
  assert.deepEqual([s.ST.halts, s.ST.estimated, s.ST.medianAbsError, s.ST.within5], [1, 1, 1, 1])
})

test('only real exits: a halt inside must come before, a run is taken once, unreported exits are skipped', () => {
  const touch = { n: '69001', start: '2026-12-17', stops: [at('BJD', 0, 590, 591, 0), at('GER', 1, 600, 601, 2), at('VTA', 0, 610, 611, 3)] }
  const silent = { n: '19003', start: '2026-12-17', stops: [at('BH', 1, 595, 600, 0), at('ST', 1, 650, 655, null, null), at('UDN', 0, 660, 661, 12)] }
  const twice = { n: '19005', start: '2026-12-17', stops: [at('BH', 1, 595, 600, 0), at('ST', 1, 650, 655, 3), at('UDN', 0, 660, 661, 4)] }
  const list = cases([rep('2026-12-17', [touch, silent, twice]), rep('2026-12-18', [twice])])
  assert.deepEqual(list.map(c => [c.n, c.reason]), [['69001', 'no halt inside before'], ['19005', 'estimated']])
  assert.equal(list[1].date, '2026-12-18')
})
