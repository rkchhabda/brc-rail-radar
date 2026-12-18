// node --test sim.test.mjs  — scheduled-movement engine, fictional fixtures only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { legState, activeRuns, measure, along, stationBoard, istParts, weekday, hms, DAY } from './sim.js'

const ALL = 127
const day = istParts(Date.parse('2026-12-18T12:00:00+05:30')).day // a Friday
// [number, from, to, start, end, dwell, mask, src, key, corridor, calendar, evidence, kind, variant]
const leg = (n, a, b, start, end, dwell = 0, mask = ALL, src = 0, kind = 'halt') => [n, a, b, start, end, dwell, mask, src, [a, b].sort().join('-'), 'X', 'test', 'fixture', kind, 'v']

test('IST day and weekday', () => {
  assert.equal(weekday(day), 5)
  assert.equal(hms(30 + 3600 * 25), '01:00:30')
})

test('interpolates between timing points with second precision', () => {
  const l = leg('00001', 'AAA', 'BBB', 36000, 36060)
  assert.equal(legState(l, day, 36030).f, 0.5)
  assert.equal(legState(l, day, 35999), null)
})

test('halt keeps the train stationary until departure', () => {
  const l = leg('00001', 'AAA', 'BBB', 36000, 36600, 120)
  const s = legState(l, day, 36650)
  assert.equal(s.halted, true); assert.equal(s.f, 1)
  assert.equal(legState(l, day, 36720), null)
})

test('midnight rollover: leg starting before midnight continues after it', () => {
  const l = leg('00002', 'AAA', 'BBB', 86340, 86460) // 23:59:00 → 00:01:00 next day
  assert.ok(legState(l, day, 86399))
  const after = legState(l, day + 1, 30)
  assert.ok(after); assert.equal(after.originDay, day)
})

test('running days apply to the leg day 0, including day-2 legs', () => {
  const fridayOnly = 1 << 5
  const l = leg('00003', 'AAA', 'BBB', 3600, 7200, 0, fridayOnly)
  assert.ok(legState(l, day, 5000))
  assert.equal(legState(l, day + 1, 5000), null)
  const late = leg('00003', 'AAA', 'BBB', DAY + 3600, DAY + 7200, 0, fridayOnly) // printed on next calendar day
  assert.ok(legState(late, day + 1, 5000))
  assert.equal(legState(late, day, 5000), null)
})

test('one marker per train, WTT preferred over fallback', () => {
  const runs = activeRuns([leg('00004', 'AAA', 'BBB', 0, 7200, 0, ALL, 1), leg('00004', 'CCC', 'DDD', 0, 7200, 0, ALL, 0), leg('00005', 'AAA', 'BBB', 0, 7200)], day, 100)
  assert.equal(runs.size, 2)
  assert.equal(runs.get('00004').leg[1], 'CCC')
})

test('position along stored path honours travel direction', () => {
  const m = measure([[0, 0], [10, 0], [10, 10]])
  assert.deepEqual([along(m, 0.5, false).x, along(m, 0.5, false).y], [10, 0])
  const r = along(m, 0.25, true)
  assert.deepEqual([r.x, r.y], [10, 5])
  assert.ok(Math.abs(Math.sin(r.angle) + 1) < 1e-9 && Math.abs(Math.cos(r.angle)) < 1e-9) // heading back towards (10,0)
})

test('station board lists passes and departures in time order', () => {
  const legs = [leg('00006', 'AAA', 'BBB', 3600, 4000, 0, ALL, 0, 'pass'), leg('00006', 'BBB', 'CCC', 4000, 4500), leg('00007', 'BBB', 'DDD', 3900, 4300)]
  const b = stationBoard(legs, 'BBB', day, 3500, 7200)
  assert.deepEqual(b.map(e => e.number + e.type), ['00007dep', '000006pass'.slice(1), '00006dep'])
})

test('missing calendar bits never activate a leg', () => {
  assert.equal(legState(leg('00008', 'AAA', 'BBB', 0, 7200, 0, 0), day, 100), null)
})

test('zero-length schematic paths do not produce NaN positions', () => {
  const p = along({ pts: [[10, 20]], cum: [0], len: 0 }, 0.5, false)
  assert.deepEqual([p.x, p.y, p.angle], [10, 20, 0])
})
