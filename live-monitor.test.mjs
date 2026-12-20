// node --test live-monitor.test.mjs — station feeds (Refresh live).
import test from 'node:test'
import assert from 'node:assert/strict'
import { delayMinutes, parseStationFeed, parseMapFeed, StationFeeds, refreshAll, LIVE_STATIONS, MAP_ENDPOINT, interchangeRows } from './live-monitor.js'

const NOW = Date.parse('2026-12-19T21:47:00+05:30')
const train = (number, live) => ({ number, name: 'T' + number, live_data: { train_no: number, startDate: '19 Dec 2026', last_update_isodate: '2026-12-19T21:46:02+05:30',
  cur_stn: 'VRM', arrived: false, departed: false, cancelled: false, diverted: false, platform: '1', delay_in_arrival: '00:12', delay_in_departure: '00:14',
  scheduled_arrival: '2026-12-19T21:15:00+05:30', scheduled_departure: '2026-12-19T21:20:00+05:30', actArr: '21:27, 19 Dec', actDep: '21:34, 19 Dec', ...live } })
const feed = (code, trains) => ({ station: { code }, trains })

test('delay text', () => {
  assert.equal(delayMinutes('00:18'), 18)
  assert.equal(delayMinutes('01:58'), 118)
  assert.equal(delayMinutes('RIGHT TIME'), 0)
  assert.equal(delayMinutes('-00:05'), -5)
  assert.equal(delayMinutes(''), null)
  assert.equal(delayMinutes(undefined), null)
})

test('a feed is checked against its station and bad rows are skipped', () => {
  assert.throws(() => parseStationFeed(feed('BH', []), 'BRC', NOW), /could not be verified/)
  const rows = parseStationFeed({ data: feed('BRC', [train('20960', { arrived: true, departed: true }), { number: '11111' },
    train('22222', { train_no: '33333' }), train('44444', { last_update_isodate: '2026-12-19T23:00:00+05:30' })]) }, 'BRC', NOW)
  assert.equal(rows.length, 1)
  const r = rows[0]
  assert.equal(r.number, '20960'); assert.equal(r.station, 'BRC'); assert.equal(r.cur, 'VRM')
  assert.equal(r.arrived, true); assert.equal(r.departed, true)
  assert.equal(r.actDep, Date.parse('2026-12-19T21:34:00+05:30'))
  assert.deepEqual([r.delayArr, r.delayDep, r.platform], [12, 14, '1'])
})

test('one report per train run from several stations: last actual event, else current position', () => {
  const f = new StationFeeds()
  f.add('BRC', parseStationFeed(feed('BRC', [train('20960', { arrived: true, departed: true, last_update_isodate: '2026-12-19T21:35:00+05:30', cur_stn: 'BRC' })]), 'BRC', NOW), NOW)
  let rep = f.report('20960', Date.parse('2026-12-19') / 864e5, NOW)
  assert.equal(rep.latest.event, 'departed'); assert.equal(rep.latest.code, 'BRC'); assert.equal(rep.latest.delay, 14)
  f.add('BH', parseStationFeed(feed('BH', [train('20960', { scheduled_arrival: '2026-12-19T22:05:00+05:30', scheduled_departure: '2026-12-19T22:07:00+05:30', delay_in_arrival: '00:10' })]), 'BH', NOW), NOW)
  rep = f.report('20960', Date.parse('2026-12-19') / 864e5, NOW)
  assert.deepEqual([rep.latest.event, rep.latest.code, rep.latest.delay, rep.current], ['running', 'VRM', 10, 'VRM'])
  assert.deepEqual(rep.rows.map(r => r.code), ['BRC', 'BH'])
  assert.equal(rep.rows[0].depObserved, true); assert.equal(rep.rows[1].arrObserved, false)
  assert.equal(rep.source, 'station feed'); assert.equal(rep.date, '2026-12-19')
  assert.equal(f.report('99999', 1, NOW), null)
  f.prune(NOW + 7 * 3600_000)
  assert.equal(f.size, 0)
})

const SEEN = NOW - 120_000
const mapFeed = (rows, seen = rows.map(() => SEEN)) => ({ success: true, data: rows, meta: { observedAtMs: seen, timestamp: '2026-12-19T21:46:00+05:30' } })
const mapRow = (n, cur, next, delay, speed = 60) => [n, 2, 1, 22.2, 73.1, 180, delay, 1, 1, cur, 100, next, 105, speed]

test('live map: one reading per train, division only, stale or malformed rows dropped', () => {
  const keep = (cur, next) => ['BRC', 'VS', 'MPR'].includes(cur) || ['BRC', 'VS'].includes(next)
  const m = parseMapFeed(mapFeed([mapRow('12843', 'MPR', 'BRC', 52), mapRow('11111', 'NDLS', 'GZB', 5), ['bad'], mapRow('22956', 'BRC', 'VS', 20.4),
    mapRow('33333', 'BRC', 'VS', 7), mapRow('44444', '', 'VS', 3)], [SEEN, SEEN, SEEN, SEEN, NOW - 40 * 60_000, SEEN]), keep, NOW)
  assert.deepEqual([...m.keys()], ['12843', '22956'])
  assert.deepEqual(m.get('22956'), { number: '22956', cur: 'BRC', next: 'VS', delay: 20, stamp: SEEN, speed: 60, lat: 22.2, lon: 73.1 })
  assert.throws(() => parseMapFeed({ success: false }), /could not be verified/)
})

test('live map gives position and delay; a newer station event still wins', () => {
  const f = new StationFeeds(), day = Date.parse('2026-12-19') / 864e5
  f.addMap(parseMapFeed(mapFeed([mapRow('20960', 'VRM', 'BH', 12)]), () => true, NOW), NOW)
  let rep = f.report('20960', day, NOW)
  assert.deepEqual([rep.source, rep.latest.event, rep.latest.code, rep.latest.delay, rep.next, rep.speed], ['live map', 'running', 'VRM', 12, 'BH', 60])
  f.add('BRC', parseStationFeed(feed('BRC', [train('20960', { arrived: true, departed: true, last_update_isodate: '2026-12-19T21:35:00+05:30', cur_stn: 'BRC' })]), 'BRC', NOW), NOW)
  rep = f.report('20960', day, NOW)
  assert.deepEqual([rep.source, rep.latest.code, rep.rows.length], ['live map + station feed', 'VRM', 1])
  f.addMap(new Map(), NOW)
  rep = f.report('20960', day, NOW)
  assert.deepEqual([rep.source, rep.latest.event, rep.latest.code], ['station feed', 'departed', 'BRC'])
  assert.equal(f.size, 1)
})

test('one refresh: the live map, then every station once, spaced; stops when the service is busy', async () => {
  const calls = [], waits = []
  const ok = async (url, o) => {
    if (url === MAP_ENDPOINT) { calls.push('MAP'); return { ok: true, status: 200, json: async () => mapFeed([mapRow('12843', 'MPR', 'BRC', 52)]) } }
    const { station } = JSON.parse(o.body); calls.push(station); return { ok: true, status: 200, json: async () => feed(station, [train('20960')]) }
  }
  const f = new StationFeeds()
  const r = await refreshAll(f, { fetchImpl: ok, sleep: async ms => waits.push(ms), now: () => NOW })
  assert.deepEqual(calls, ['MAP', ...LIVE_STATIONS]); assert.equal(r.done, LIVE_STATIONS.length); assert.equal(r.mapTrains, 1); assert.deepEqual(r.problems, [])
  assert.equal(waits.length, LIVE_STATIONS.length); assert.ok(waits.every(w => w >= 3000))
  assert.equal(f.size, 2)
  let n = 0
  const busy = async () => (++n === 1 ? { ok: true, status: 200, json: async () => mapFeed([]) } : n === 3 ? { ok: false, status: 429 } : { ok: true, status: 200, json: async () => feed(LIVE_STATIONS[n - 2], []) })
  const r2 = await refreshAll(new StationFeeds(), { fetchImpl: busy, sleep: async () => {}, now: () => NOW })
  assert.equal(n, 3); assert.equal(r2.done, 1); assert.match(r2.problems[0], /busy/)
  let k = 0
  const mapBusy = async () => { k++; return { ok: false, status: 429 } }
  const r3 = await refreshAll(new StationFeeds(), { fetchImpl: mapBusy, sleep: async () => {}, now: () => NOW })
  assert.equal(k, 1); assert.equal(r3.mapTrains, null)
})

test('interchange: expected arrival from the next division, arrived trains kept, departed dropped', () => {
  const at = h => Date.parse('2026-12-19T' + h + ':00+05:30')
  const recs = [
    train('12934', { cur_stn: 'VAPI', scheduled_arrival: '2026-12-19T22:10:00+05:30', scheduled_departure: '2026-12-19T22:15:00+05:30', actArr: '22:25, 19 Dec', actDep: '22:30, 19 Dec', delay_in_arrival: '00:15', last_update_isodate: '2026-12-19T21:40:00+05:30' }),
    train('22222', { cur_stn: 'ST', arrived: true, scheduled_arrival: '2026-12-19T21:30:00+05:30', scheduled_departure: '2026-12-19T21:50:00+05:30', actArr: '21:38, 19 Dec', actDep: '21:58, 19 Dec', delay_in_arrival: '00:08', last_update_isodate: '2026-12-19T21:45:00+05:30' }),
    train('33333', { arrived: true, departed: true, last_update_isodate: '2026-12-19T21:45:00+05:30' }),
    train('44444', { scheduled_arrival: 'Source', scheduled_departure: '2026-12-19T22:30:00+05:30', actArr: '', actDep: '22:30, 19 Dec', delay_in_departure: 'RIGHT TIME' }),
    train('55555', { scheduled_arrival: '2026-12-20T04:00:00+05:30', scheduled_departure: '2026-12-20T04:05:00+05:30', actArr: '04:00, 20 Dec', actDep: '04:05, 20 Dec' })
  ]
  const recsST = parseStationFeed(feed('ST', recs), 'ST', NOW)
  const rows = interchangeRows(recsST, { now: NOW })
  assert.deepEqual(rows.map(r => [r.number, r.kind, r.state, r.delay]), [['22222', 'arr', 'arrived', 8], ['12934', 'arr', 'expected', 15], ['44444', 'dep', 'expected', 0]])
  assert.equal(rows[1].at, at('22:25')); assert.equal(rows[1].tt, at('22:10')); assert.equal(rows[1].cur, 'VAPI')
  assert.deepEqual(interchangeRows(recsST, { now: NOW, origin: false }).map(r => r.number), ['22222', '12934'])
  assert.deepEqual(interchangeRows(recsST, { now: NOW, keep: n => n !== '22222' }).map(r => r.number), ['12934', '44444'])
})
