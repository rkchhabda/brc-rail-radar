// node --test board-distances.test.mjs — board-distances.json matches the board paths in network-config.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MONITORING_GROUPS } from './network-config.js?v=lines1'

const data = JSON.parse(readFileSync(new URL('./board-distances.json', import.meta.url), 'utf8'))
const key = (a, b) => [a, b].sort().join('-')
const pairs = [...new Set(MONITORING_GROUPS.flatMap(g => g.paths.flatMap(p => p.slice(1).map((c, i) => key(p[i], c)))))]

test('every neighbouring pair on a board path has km or is listed as unmeasured', () => {
  const unmeasured = new Set(data.meta.unmeasured.map(([a, b]) => key(a, b)))
  for (const k of pairs) assert.ok(Number.isFinite(data.km[k]) !== unmeasured.has(k), k)
  for (const k of Object.keys(data.km)) assert.ok(pairs.includes(k), `${k} is not a board pair`)
})

test('chainage pairs have km, name their line and are not also unmeasured', () => {
  assert.ok(Array.isArray(data.meta.chainage))
  const unmeasured = new Set(data.meta.unmeasured.map(([a, b]) => key(a, b)))
  for (const [a, b, line] of data.meta.chainage) {
    assert.ok(data.km[key(a, b)] > 0 && line && !unmeasured.has(key(a, b)), `${a}-${b}`)
  }
  assert.equal(data.meta.chainage.length > 0, data.meta.chainage_source === 'data/station_km.csv')
})

test('KBRV and BJD are on the main line with TrainRadar km', () => {
  for (const k of ['ANND-KBRV', 'KBRV-UTD', 'BJD-KANJ', 'BJD-GER']) assert.ok(data.km[k] > 0, k)
  for (const k of ['ANND-UTD', 'GER-KANJ']) assert.equal(data.km[k], undefined, k)
})
