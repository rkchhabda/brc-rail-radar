// node --test live-monitor.test.mjs — station feeds (Refresh live).
import test from 'node:test'
import assert from 'node:assert/strict'
import { delayMinutes, parseStationFeed, StationFeeds, refreshAll, LIVE_STATIONS } from './live-monitor.js'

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

test('one refresh reads every station once, spaced, and stops when the service is busy', async () => {
  const calls = [], waits = []
  const ok = async (url, o) => { const { station } = JSON.parse(o.body); calls.push(station); return { ok: true, status: 200, json: async () => feed(station, [train('20960')]) } }
  const f = new StationFeeds()
  const r = await refreshAll(f, { fetchImpl: ok, sleep: async ms => waits.push(ms), now: () => NOW })
  assert.deepEqual(calls, LIVE_STATIONS); assert.equal(r.done, LIVE_STATIONS.length); assert.deepEqual(r.problems, [])
  assert.equal(waits.length, LIVE_STATIONS.length - 1); assert.ok(waits.every(w => w >= 3000))
  assert.equal(f.size, 1)
  let n = 0
  const busy = async () => (++n === 2 ? { ok: false, status: 429 } : { ok: true, status: 200, json: async () => feed(LIVE_STATIONS[n - 1], []) })
  const r2 = await refreshAll(new StationFeeds(), { fetchImpl: busy, sleep: async () => {}, now: () => NOW })
  assert.equal(n, 2); assert.equal(r2.done, 1); assert.match(r2.problems[0], /busy/)
})
