import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { allowanceIndex, recoverable, delayAhead } from './allowances.js'

const rows = ['GDA', 'VKG', 'TBA', 'OD', 'BAJ', 'SNA', 'ANND'].map(code => ({ code }))
const allow = allowanceIndex({ trains: { '69190': [['TBA', 2, 0], ['BAJ', 5, 0], ['SNA', 13, 0]] } }).get('69190')

test('allowance index: per train and station, bad rows ignored, repeats added', () => {
  const idx = allowanceIndex({ trains: { '12345': [['BRC', 7, 2], ['BRC', 0, 1, 1], ['X', -1, 0], ['Y', 'a', 0]], bad: [['BRC', 1, 1]], '23456': [] } })
  assert.deepEqual([...idx.keys()], ['12345'])
  assert.deepEqual(idx.get('12345').get('BRC'), { ea: 7, tr: 3, flag: true })
  assert.equal(idx.get('12345').has('X'), false)
  assert.equal(allowanceIndex(null).size, 0)
})

test('time made up between two timeline rows', () => {
  assert.equal(recoverable(rows, allow, 0, 6), 20)
  assert.equal(recoverable(rows, allow, 2, 6), 18, 'TBA itself is behind')
  assert.equal(recoverable(rows, allow, 0, 3), 2)
  assert.equal(recoverable(rows, undefined, 0, 6), 0)
})

test('expected delay ahead: allowances first, never early', () => {
  // 69190 on 20 Dec 2026: 51 min late at GDA; the WTT gives 20 min EA to ANND; NTES expected +30.
  assert.equal(delayAhead(rows, allow, 0, 51, 6), 31)
  assert.equal(delayAhead(rows, allow, 0, 51, 0), 51)
  assert.equal(delayAhead(rows, allow, 0, 10, 6), 0)
  assert.equal(delayAhead(rows, allow, 0, -3, 6), -3, 'an early train keeps its figure')
})

test('allowances.json: well-formed, radar trains only, known WTT figures', () => {
  const data = JSON.parse(readFileSync(new URL('./allowances.json', import.meta.url)))
  const snap = JSON.parse(readFileSync(new URL('./docs/snapshot.json', import.meta.url)))
  assert.equal(data.meta.format, 'brc-rail-radar-allowances/1')
  for (const [n, list] of Object.entries(data.trains)) {
    assert.ok(snap.trains[n], n + ' is a radar train')
    for (const [code, ea, tr] of list) {
      assert.ok(snap.stations[code], n + ' ' + code + ' is a radar station')
      assert.ok(Number.isInteger(ea) && Number.isInteger(tr) && ea >= 0 && tr >= 0 && ea + tr > 0 && ea + tr <= 60, n + ' ' + code)
    }
  }
  const at = (n, code) => data.trains[n].find(r => r[0] === code)
  // WTT page 44 (Bharuch–Vadodara DN): 22929 EA 3 at VS, TR 4 at BRC
  assert.deepEqual(at('22929', 'VS').slice(0, 3), ['VS', 3, 0])
  assert.deepEqual(at('22929', 'BRC').slice(0, 3), ['BRC', 0, 4])
  // WTT page 195 (Godhra–Anand): 69190 EA 20 on the way to ANND
  assert.equal(data.trains['69190'].reduce((s, r) => s + r[1], 0), 20)
})
