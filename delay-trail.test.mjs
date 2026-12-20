// node --test delay-trail.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { DelayTrail } from './delay-trail.js'

const T = Date.parse('2026-12-20T09:00:00+05:30'), M = 60_000
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) } }

test('readings: new place or new delay only, never older ones', () => {
  const t = new DelayTrail(memory())
  assert.equal(t.note('12934', 1, { code: 'BH', at: T, delay: 5 }), true)
  assert.equal(t.note('12934', 1, { code: 'BH', at: T + M, delay: 5 }), false)   // nothing new
  assert.equal(t.note('12934', 1, { code: 'BH', at: T - M, delay: 6 }), false)   // older
  assert.equal(t.note('12934', 1, { code: 'BH', at: T + 2 * M, delay: 6 }), true)
  assert.equal(t.note('1293', 1, { code: 'BH', at: T, delay: 5 }), false)
  assert.equal(t.note('12934', 1, { code: 'BH', at: T + 3 * M, delay: 6.5 }), false)
  assert.equal(t.points('12934', 1).length, 2)
})

test('section change: minutes lost or regained between two places', () => {
  const t = new DelayTrail(memory())
  assert.equal(t.segment('12934', 1), null)
  t.note('12934', 1, { code: 'BH', at: T, delay: 5 })
  t.note('12934', 1, { code: 'BH', at: T + M, delay: 6 })
  assert.equal(t.segment('12934', 1), null, 'one place only')
  t.note('12934', 1, { code: 'BRC', at: T + 50 * M, delay: 12 })
  const s = t.segment('12934', 1)
  assert.deepEqual([s.a, s.b, s.gain / 60, s.recovery / 60], ['BH', 'BRC', -6, -6])
  t.note('12934', 1, { code: 'ANND', at: T + 80 * M, delay: 8 })
  const s2 = t.segment('12934', 1)
  assert.deepEqual([s2.a, s2.b, s2.gain / 60, s2.recovery / 60], ['BRC', 'ANND', 4, 4])
  t.note('20901', 1, { code: 'ST', at: T, delay: -3 })
  t.note('20901', 1, { code: 'BH', at: T + 40 * M, delay: 2 })
  assert.deepEqual([t.segment('20901', 1).gain / 60, t.segment('20901', 1).recovery / 60], [-5, -2], 'early running is not counted as recovery')
})

test('kept in the browser for a day', () => {
  const store = memory()
  const t = new DelayTrail(store)
  t.note('12934', 1, { code: 'BH', at: T, delay: 5 })
  t.save(T)
  assert.deepEqual(new DelayTrail(store).points('12934', 1), [{ code: 'BH', at: T, delay: 5 }])
  t.save(T + 31 * 3600_000)
  assert.equal(new DelayTrail(store).points('12934', 1).length, 0)
  assert.equal(new DelayTrail({ getItem: () => '{bad' }).runs.size, 0)
})
