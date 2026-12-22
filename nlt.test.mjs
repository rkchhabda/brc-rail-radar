import test from 'node:test'
import assert from 'node:assert/strict'
import { daySummary, nltPoints, allowanceBetween, nltState } from './nlt.js'

const T = '2026-12-22T'
const ms = s => Date.parse(T + s + ':00+05:30')
const row = (code, arr, dep) => ({ code, arr, dep })
// ST → BH → BRC → GDA through train (received at ST, handed over at GDA)
const thru = [row('ST', 1, 2), row('BH', 3, 4), row('BRC', 5, 6), row('GDA', 7, 8)]
const allow = new Map([['BH', { ea: 3, tr: 5 }], ['BRC', { ea: 7, tr: 0 }], ['GDA', { ea: 6, tr: 0 }], ['ST', { ea: 8, tr: 0 }]])
const visits = o => new Map(Object.entries(o))

test('entry and exit points: GDA, ST and GER only; ADI side enters and leaves at GER', () => {
  assert.deepEqual(nltPoints(thru), { entry: { code: 'ST', kind: 'arr', index: 0 }, exit: { code: 'GDA', kind: 'dep', index: 3 } })
  const adi = [row('ADI', null, 1), row('MAN', 2, 3), row('ND', 4, 5), row('BRC', 6, 7), row('ST', 8, 9)]
  assert.deepEqual(nltPoints(adi, ['ADI', 'MAN', 'VTA']).entry, { code: 'GER', kind: 'arr', index: 1 })
  const toAdi = [row('BRC', null, 1), row('ND', 2, 3), row('ADI', 4, null)]
  assert.deepEqual(nltPoints(toAdi, ['ADI']), { entry: { code: 'BRC', kind: 'origin', index: 0 }, exit: { code: 'GER', kind: 'dep', index: 2 } })
  const ends = [row('ST', 1, 2), row('BRC', 3, null)]
  assert.deepEqual(nltPoints(ends).exit, { code: 'BRC', kind: 'end', index: 1 })
  assert.equal(nltPoints([row('ADI', 1, 2)], ['ADI']), null)
  // the timeline starts where the train comes into view: ST without an arrival time
  const fromMumbai = [row('ST', null, 2), row('BRC', 3, 4), row('GDA', 5, null)]
  assert.equal(nltPoints(fromMumbai, [], 'BL').entry.kind, 'arr', 'from Bandra: received at ST on arrival')
  assert.equal(nltPoints(fromMumbai, [], 'ST').entry.kind, 'dep', 'starting at ST: received at its departure')
  assert.equal(nltPoints([row('BRC', null, 1), row('GDA', 2, null)], [], 'BRC').entry.kind, 'origin')
})

test('allowance between rows, each station once', () => {
  assert.equal(allowanceBetween(thru, allow, 0, 3), 21, 'ST minutes are before the Division has the train')
  assert.equal(allowanceBetween(thru, allow, 1, 3), 13)
  assert.equal(allowanceBetween(thru, undefined, 0, 3), 0)
})

test('NLT: received 30 late at ST, handed over 29 late at GDA', () => {
  const s = nltState({ rows: thru, allow, current: null, visits: visits({
    ST: { schArr: ms('10:00'), actArr: ms('10:30') }, GDA: { schDep: ms('13:00'), actDep: ms('13:29') } }) })
  assert.equal(s.status, 'nlt'); assert.equal(s.entryDelay, 30); assert.equal(s.exitDelay, 29); assert.equal(s.lost, -1)
  const l = nltState({ rows: thru, allow, current: null, visits: visits({
    ST: { schArr: ms('10:00'), actArr: ms('10:30') }, GDA: { schDep: ms('13:00'), actDep: ms('13:35') } }) })
  assert.equal(l.status, 'lost'); assert.equal(l.lost, 5)
})

test('running: time in hand, amber and red', () => {
  const at = { ST: { schArr: ms('10:00'), actArr: ms('10:30') } }
  // 30 late at entry, 40 late at BH: 7 + 6 ahead → best exit 27, still NLT possible; 21 total, 18 used
  let s = nltState({ rows: thru, allow, visits: visits(at), current: { code: 'BH', delay: 40 } })
  assert.equal(s.ahead, 13); assert.equal(s.inHand, 3); assert.equal(s.projected, 27); assert.equal(s.status, 'amber')
  s = nltState({ rows: thru, allow, visits: visits(at), current: { code: 'BH', delay: 31 } })
  assert.equal(s.status, 'ok')
  s = nltState({ rows: thru, allow, visits: visits(at), current: { code: 'BRC', delay: 40 } })
  assert.equal(s.inHand, -4); assert.equal(s.status, 'red', 'cannot be NLT even using the 6 min left')
  // running to time is never flagged, however little allowance is left
  s = nltState({ rows: thru, allow, visits: visits(at), current: { code: 'BRC', delay: 30 } })
  assert.equal(s.status, 'ok')
})

test('not judged without a time at the entry point; trains with no allowance flag on any loss', () => {
  assert.equal(nltState({ rows: thru, allow, visits: visits({}), current: { code: 'BH', delay: 40 } }).status, 'waiting')
  const at = { ST: { schArr: ms('10:00'), actArr: ms('10:05') } }
  assert.equal(nltState({ rows: thru, allow: undefined, visits: visits(at), current: { code: 'BH', delay: 6 } }).status, 'red')
  assert.equal(nltState({ rows: thru, allow: undefined, visits: visits(at), current: { code: 'BH', delay: 5 } }).status, 'ok')
  // early at entry counts as right time
  const early = { ST: { schArr: ms('10:00'), actArr: ms('09:55') } }
  assert.equal(nltState({ rows: thru, allow, visits: visits(early), current: { code: 'BH', delay: 0 } }).entryDelay, 0)
  // starting inside: right time start expected
  const o = [row('BRC', null, 1), row('ANND', 2, 3), row('GER', 4, null)]
  const s = nltState({ rows: o, allow: new Map([['ANND', { ea: 3, tr: 0 }]]), visits: visits({}), current: { code: 'BRC', delay: 4 } })
  assert.equal(s.entryDelay, 0); assert.equal(s.status, 'red')
})

test('day summary: each train once, exits since 00:00 only, percentage NLT', () => {
  const st = status => ({ status })
  const from = 1000
  const d = daySummary([
    { n: '1', state: st('nlt'), exitAt: 2000 }, { n: '2', state: st('lost'), exitAt: 3000 },
    { n: '3', state: st('nlt'), exitAt: 500 }, { n: '4', state: st('waiting'), exitAt: 2500 },
    { n: '5', state: st('ok'), exitAt: null }, { n: '1', state: st('lost'), exitAt: 1500 },
  ], from)
  assert.deepEqual([d.crossed, d.lost, d.nlt, d.pct], [2, 1, 1, 50])
  assert.deepEqual(d.list.map(j => j.n), ['2', '1'])
  assert.equal(daySummary([], from).pct, null)
})

test('a finished run: arrival at the exit and departure at the entry stand in', () => {
  const at = h => Date.parse(T + h + ':00+05:30')
  const rows = [{ code: 'GDA', arr: 1 }, { code: 'BRC', arr: 1 }, { code: 'ST', arr: 1 }]
  const visits = new Map([['GDA', { code: 'GDA', schDep: at('06:00'), actDep: at('06:20') }],
    ['ST', { code: 'ST', schArr: at('08:00'), actArr: at('08:15'), schDep: at('08:05'), actDep: null }]])
  assert.equal(nltState({ rows, visits, allow: null, current: null }).status, 'waiting', 'still running: wait for the departure')
  const s = nltState({ rows, visits, allow: null, current: null, final: true })
  assert.deepEqual([s.status, s.entryDelay, s.exitDelay], ['nlt', 20, 15])
})
