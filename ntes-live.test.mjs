// node --test ntes-live.test.mjs — NTES delays from the backend.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apiBase, LIVE_API_BASE_URL, nearest, readTrain, NtesLive, delayedState, delayedRuns, fetchTrains } from './ntes-live.js'
import { activeRuns, istParts } from './sim.js'
import { classifyDelay, boardReading } from './live.js'

const at = s => Date.parse(s + '+05:30')
const DAY0 = istParts(at('2026-12-20T12:00')).day
const trains = { 12951: { tr_days: { ST: 0, BRC: 0 } }, 12834: { tr_days: { BH: 2, BRC: 2 } } }
const now = at('2026-12-20T21:52')
const row = x => ({ trainNumber: '12951', trainName: 'RAJDHANI', lastStation: 'BRC', scheduledArrival: '21:40', actualArrival: null,
  scheduledDeparture: '21:50', actualDeparture: null, delayMinutes: 20, platform: '1', status: 'Expected', source: 'ntes',
  updatedAt: new Date(now).toISOString(), ...x })
const feed = (...t) => ({ lastSuccessfulSync: new Date(now).toISOString(), stale: false, count: t.length, trains: t })
const load = (...t) => { const l = new NtesLive(); l.add(feed(...t), trains, now); return l }
// ST 20:40 → BRC 21:40, ten minutes' halt, → ANND 22:20
const leg = (a, b, s, e, dwell) => ['12951', a, b, s * 60, e * 60, dwell * 60, 127, 1, a + '-' + b, '', '', '', 'halt', 'TR']
const legs = [leg('ST', 'BRC', 1240, 1300, 10), leg('BRC', 'ANND', 1310, 1340, 0)]

test('the API address can be local or off, and nothing else', () => {
  assert.equal(apiBase(''), LIVE_API_BASE_URL)
  assert.equal(apiBase('?api=off'), null)
  assert.equal(apiBase('?api=http://localhost:8000/x'), 'http://localhost:8000')
  assert.equal(apiBase('?api=http://127.0.0.1:8000'), 'http://127.0.0.1:8000')
  for (const bad of ['https://evil.example', 'http://localhost.evil.example', 'javascript:alert(1)', 'nonsense'])
    assert.equal(apiBase('?api=' + encodeURIComponent(bad)), LIVE_API_BASE_URL)
})

test('clock times take the nearest day', () => {
  assert.equal(nearest(23 * 60 + 50, at('2026-12-21T00:05')), at('2026-12-20T23:50'))
  assert.equal(nearest(5, at('2026-12-20T23:55')), at('2026-12-21T00:05'))
})

test('an expected train has a delay but is not reported at the station', () => {
  const r = load(row()).report('12951', DAY0)
  assert.deepEqual(r.latest, { code: 'BRC', event: 'expected', at: now, delay: 20 })
  assert.equal(r.current, null)
  assert.equal(r.rows[0].arrObserved, false)
  assert.equal(r.rows[0].depObserved, false)
  assert.equal(r.rows[0].arr, at('2026-12-20T22:00'))
  assert.equal(classifyDelay(r), 'late-30')
})

test('arrived and departed trains carry real times', () => {
  const a = load(row({ status: 'Arrived', actualArrival: '21:48', delayMinutes: 8 })).report('12951', DAY0)
  assert.deepEqual(a.latest, { code: 'BRC', event: 'arrived', at: at('2026-12-20T21:48'), delay: 8 })
  assert.equal(a.rows[0].depObserved, false)
  const d = load(row({ status: 'Departed', actualArrival: '21:48', actualDeparture: '21:51', delayMinutes: 8 })).report('12951', DAY0)
  assert.deepEqual(d.latest, { code: 'BRC', event: 'departed', at: at('2026-12-20T21:51'), delay: 1 })
})

test('the run date allows for long delays, midnight and multi-day journeys', () => {
  const stamp = at('2026-12-20T02:10')
  const t = readTrain(row({ trainNumber: '12834', lastStation: 'BH', scheduledArrival: '23:39', scheduledDeparture: '23:41',
    delayMinutes: 236, updatedAt: new Date(stamp).toISOString() }), trains, stamp)
  assert.equal(t.schArr, at('2026-12-19T23:39'))
  assert.equal(t.start, DAY0 - 1 - 2)
  const over = readTrain(row({ scheduledArrival: '23:58', scheduledDeparture: '00:03', delayMinutes: 0, updatedAt: new Date(at('2026-12-20T23:50')).toISOString() }), trains, at('2026-12-20T23:50'))
  assert.equal(over.schDep, at('2026-12-21T00:03'))
})

test('unusable rows fall back to the timetable', () => {
  for (const bad of [{ trainNumber: '99999' }, { lastStation: 'GDA' }, { delayMinutes: null }, { status: 'Lost' }, { updatedAt: 'x' },
    { scheduledArrival: null, scheduledDeparture: null }, { scheduledArrival: '25:00', scheduledDeparture: null },
    { delayMinutes: 0, scheduledArrival: '21:20', scheduledDeparture: '21:25' }]) // expected time long past
    assert.equal(readTrain(row(bad), trains, now), null, JSON.stringify(bad))
  assert.equal(readTrain(null, trains, now), null)
  assert.throws(() => new NtesLive().add({}, trains))
})

test('cancelled trains are marked and never moved', () => {
  const l = load(row({ status: 'Cancelled', delayMinutes: null }))
  assert.equal(l.report('12951', DAY0).cancelled, true)
  assert.equal(l.shift('12951', now), null)
})

test('a report belongs to one run date', () => assert.equal(load(row()).report('12951', DAY0 - 1), null))

test('a late train is drawn where the timetable had it that many minutes ago', () => {
  const l = load(row()), shift = n => l.shift(n, now)
  const late = delayedRuns(legs, at('2026-12-20T21:30'), shift).get('12951')
  assert.equal(late.leg[2], 'BRC')
  assert.ok(Math.abs(late.f - 0.5) < 1e-9)   // 21:30 less 20 min = 21:10, half way
  assert.equal(late.delay, 20)
  // 22:30: the timetable has finished, the late train is still running.
  const day = istParts(at('2026-12-20T22:30'))
  assert.equal(activeRuns(legs, day.day, day.tod).size, 0)
  assert.equal(delayedRuns(legs, at('2026-12-20T22:30'), shift).get('12951').leg[2], 'ANND')
})

test('without live data the result is exactly the timetable', () => {
  const snap = JSON.parse(readFileSync(new URL('./docs/snapshot.json', import.meta.url)))
  for (const t of ['2026-12-20T00:01', '2026-12-20T08:30', '2026-12-20T23:59']) {
    const { day, tod } = istParts(at(t)), plain = activeRuns(snap.legs, day, tod), ours = delayedRuns(snap.legs, at(t), () => null)
    assert.equal(ours.size, plain.size)
    for (const [n, r] of plain) assert.deepEqual(ours.get(n), r)
  }
})

test('a train reported at a platform is held there until it departs', () => {
  const l = load(row({ status: 'Arrived', actualArrival: '21:40', delayMinutes: 0 })), run = l.shift('12951', now)
  assert.deepEqual([delayedState(legs[1], now, run).f, delayedState(legs[1], now, run).halted], [0, true])
  assert.equal(delayedState(legs[1], now + 15 * 60_000, run).halted, false)
})

test("another day's run of the same number keeps its own timetable", () => {
  const run = { ...load(row()).shift('12951', now), start: DAY0 - 1 }
  assert.equal(delayedState(legs[0], at('2026-12-20T21:10'), run).delay, undefined)
})

test('a train that leaves the boards keeps its last report until it leaves the Division', () => {
  const l = load(row({ status: 'Departed', actualArrival: '21:48', actualDeparture: '21:51' }))
  l.add(feed(), trains, now + 3 * 60 * 60_000)
  assert.ok(l.shift('12951', now + 3 * 60 * 60_000), 'kept past 90 min (the delayed timetable decides when it has left)')
  l.add(feed(), trains, now + 13 * 60 * 60_000)
  assert.equal(l.shift('12951', now + 13 * 60 * 60_000), null, 'a run never seen again is dropped in the end')
})

test('the station board shows NTES expected times as expected, not actual', () => {
  const r = load(row()).report('12951', DAY0)
  const e = { number: '12951', origin: DAY0, type: 'arr', abs: DAY0 * 86400 + 1300 * 60 }
  const b = boardReading(e, 'BRC', undefined, r, now)
  assert.equal(b.expected, at('2026-12-20T22:00'))
  assert.equal(b.actual, undefined)
})

test('requests send nothing about the visitor, and errors are reported', async () => {
  let seen
  await fetchTrains('https://x.example', async (url, o) => { seen = [url, o]; return { ok: true, json: async () => feed() } })
  assert.equal(seen[0], 'https://x.example/api/trains')
  assert.equal(seen[1].credentials, 'omit')
  await assert.rejects(fetchTrains('https://x.example', async () => ({ ok: false, status: 429 })), /429/)
})

test('day log: stations passed today join the NTES report with actual times', async () => {
  const { readLogEvent } = await import('./ntes-live.js')
  const tr = { '69190': { tr_days: { GDA: 0, ANND: 0 } } }
  const ev = { trainNumber: '69190', station: 'GDA', status: 'Arrived', scheduledArrival: '2026-12-20T12:40+05:30',
    actualArrival: '2026-12-20T13:31+05:30', scheduledDeparture: '2026-12-20T12:42+05:30', actualDeparture: null }
  const v = readLogEvent(ev, tr)
  assert.equal(v.code, 'GDA'); assert.equal(v.actDep, null)
  assert.equal(Math.round((v.actArr - v.schArr) / 60000), 51)
  assert.equal(readLogEvent({ ...ev, actualArrival: null }, tr), null, 'nothing observed yet')
  assert.equal(readLogEvent({ ...ev, status: 'Cancelled' }, tr), null)
  assert.equal(readLogEvent({ ...ev, trainNumber: '99999' }, tr), null, 'not in the timetable')
  // a departure time is only taken once NTES says Departed
  assert.equal(readLogEvent({ ...ev, actualDeparture: '2026-12-20T13:33+05:30' }, tr).actDep, null)
  assert.equal(readLogEvent({ ...ev, status: 'Departed', actualDeparture: '2026-12-20T13:33+05:30' }, tr).actDep, Date.parse('2026-12-20T13:33+05:30'))

  const now = Date.parse('2026-12-20T13:47+05:30')
  const l = new NtesLive()
  l.add({ lastSuccessfulSync: new Date(now).toISOString(), trains: [{ trainNumber: '69190', lastStation: 'ANND', scheduledArrival: '15:05',
    delayMinutes: 30, status: 'Expected', updatedAt: '2026-12-20T08:15:00Z' }] }, tr, now)
  l.addLog({ events: [ev, { ...ev, trainNumber: '69190', station: 'XYZ' }] }, tr)
  const day = Math.floor((now / 1000 + 19800) / 86400)
  const rep = l.report('69190', day)
  assert.deepEqual(rep.rows.map(r => r.code), ['GDA', 'ANND'])
  assert.equal(rep.rows[0].arrObserved, true); assert.equal(rep.rows[0].delayArr, 51)
  assert.equal(rep.rows[1].arrObserved, false, 'the forecast stays a forecast')
  assert.equal(rep.latest.event, 'expected'); assert.equal(rep.delay, 30)
  assert.equal(l.report('69190', day - 1), null, 'another run date')
  assert.throws(() => l.addLog({}, tr))
  // a train passing GER has no day number there: its neighbour's is used
  const pass = readLogEvent({ trainNumber: '12901', station: 'GER', status: 'Departed', scheduledArrival: '2026-12-22T05:10+05:30',
    actualArrival: '2026-12-22T05:31+05:30', scheduledDeparture: '2026-12-22T05:10+05:30', actualDeparture: '2026-12-22T05:31+05:30' },
    { '12901': { tr_days: { ST: 0, BRC: 0, ND: 1, ADI: 1 } } })
  assert.equal(pass.code, 'GER'); assert.equal(Math.round((pass.actDep - pass.schDep) / 60000), 21)
  assert.equal(pass.start, Math.floor((Date.parse('2026-12-22T05:10+05:30') / 1000 + 19800) / 86400) - 1)
})

test('day-log fallback keeps departed trains reported after refresh and preserves last known times', () => {
  const tr = { '69217': { tr_days: { ANND: 0, CBY: 0 } } }
  const seenAt = '2026-12-20T08:10:00Z'
  const now = Date.parse('2026-12-20T08:37:00Z')
  const day = Math.floor((now / 1000 + 19800) / 86400)
  const l = new NtesLive()
  l.addLog({ events: [{
    trainNumber: '69217', station: 'ANND', status: 'Departed',
    scheduledArrival: null, actualArrival: null,
    scheduledDeparture: '2026-12-20T13:35+05:30', actualDeparture: '2026-12-20T13:40+05:30',
    platform: '4', seenAt,
  }] }, tr)
  const shifted = l.shift('69217', now)
  assert.ok(shifted, 'falls back to day log when missing from /api/trains')
  assert.equal(shifted.delay, 5)
  assert.equal(shifted.stamp, Date.parse(seenAt))
  const rep = l.report('69217', day)
  assert.equal(rep.stamp, Date.parse(seenAt))
  assert.equal(rep.latest.event, 'departed')
  assert.equal(rep.rows[0].depObserved, true)

  // Missing actual/expected fields in a follow-up update keep previously known values.
  const t2 = Date.parse('2026-12-20T08:40:00Z')
  l.add({ lastSuccessfulSync: new Date(t2).toISOString(), trains: [{
    trainNumber: '69217', lastStation: 'ANND', scheduledDeparture: '13:35',
    actualDeparture: '13:40', expectedDeparture: '13:40', delayMinutes: 5,
    status: 'Departed', updatedAt: new Date(t2).toISOString(),
  }] }, tr, t2)
  const t3 = Date.parse('2026-12-20T08:42:00Z')
  l.add({ lastSuccessfulSync: new Date(t3).toISOString(), trains: [{
    trainNumber: '69217', lastStation: 'ANND', scheduledDeparture: '13:35',
    actualDeparture: null, expectedDeparture: null, delayMinutes: 5,
    status: 'Expected', updatedAt: new Date(t3).toISOString(),
  }] }, tr, t3)
  const kept = l.shift('69217', t3)
  assert.equal(kept.departed, true)
  assert.equal(kept.actDep, Date.parse('2026-12-20T13:40+05:30'))
  assert.equal(kept.expDep, Date.parse('2026-12-20T13:40+05:30'))
})
