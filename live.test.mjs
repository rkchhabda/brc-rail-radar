// node --test live.test.mjs — live-report parsing and request discipline. Synthetic fixtures, fake fetch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readLive, requestLive, isoDate, _resetForTests, ENDPOINT } from './live.js'

const day = Math.floor((Date.parse('2026-12-17T12:00:00+05:30') / 1000 + 19800) / 86400)
const T = s => Date.parse('2026-12-18T' + s + '+05:30') / 1000
const now = Date.parse('2026-12-18T08:30:00+05:30')
const fixture = (over = {}) => ({
  train_number: '00001', start_date: '17-12-2026', curStn: 'BBB', lastUpdateIsoDate: '2026-12-18T08:25:00+05:30',
  source_station: 'AAA', destination_station: 'DDD', eta: false,
  days_schedule: [
    { station_code: 'AAA', sch_departure_tm: T('07:00:00'), actual_departure_tm: T('07:05:00'), delay_in_departure: 5, source: 'gps', stops: true },
    { station_code: 'BBB', sch_arrival_tm: T('08:00:00'), actual_arrival_tm: T('08:12:00'), delay_in_arrival: 12, source: 'gps', curStn: true },
    { station_code: 'CCC', sch_arrival_tm: T('09:00:00'), actual_arrival_tm: T('09:10:00'), source: 'eta' }
  ], ...over
})

test('run date sent as the IST start day', () => assert.equal(isoDate(day), '2026-12-17'))

test('reads latest observed event, ignores ETA rows', () => {
  const r = readLive(fixture(), '00001', day, now)
  assert.deepEqual([r.latest.code, r.latest.event, r.latest.delay], ['BBB', 'arrived', 12])
  assert.equal(r.rows[2].arrObserved, false)
  assert.equal(Math.round(r.ageMin), 5); assert.equal(r.old, false)
})

test('times after the report stamp are not treated as observed', () => {
  const f = fixture({ lastUpdateIsoDate: '2026-12-18T08:00:00+05:30' })
  assert.equal(readLive(f, '00001', day, now).latest.code, 'AAA')
})

test('rejects a report for another run date or train', () => {
  assert.throws(() => readLive(fixture({ start_date: '18-12-2026' }), '00001', day, now), /different run date/)
  assert.throws(() => readLive(fixture({ train_number: '00002' }), '00001', day, now), /different train/)
  assert.throws(() => readLive({ data: {} }, '00001', day, now), /No live report/)
})

test('flags old reports', () => {
  assert.equal(readLive(fixture({ lastUpdateIsoDate: '2026-12-18T07:30:00+05:30' }), '00001', day, now).old, true)
})

test('one POST per click, cached 60 s, spaced 3 s, no credentials or referrer', async () => {
  _resetForTests()
  const calls = []
  const fake = async (url, init) => { calls.push([url, init]); return { ok: true, status: 200, json: async () => fixture({train_number: JSON.parse(init.body).train_number}) } }
  await requestLive('00001', day, fake, now)
  assert.equal(calls.length, 1)
  const [url, init] = calls[0]
  assert.equal(url, ENDPOINT); assert.equal(init.method, 'POST'); assert.equal(init.credentials, 'omit'); assert.equal(init.referrerPolicy, 'no-referrer')
  assert.deepEqual(JSON.parse(init.body), { train_number: '00001', date: '2026-12-17', provider: 'wimt' })
  assert.equal((await requestLive('00001', day, fake, now + 1000)).cached, true)
  assert.equal(calls.length, 1)
  await assert.rejects(requestLive('00002', day, fake, now + 1000), /wait/)
  await requestLive('00002', day, fake, now + 4000)
  assert.equal(calls.length, 2)
})

test('HTTP errors become readable messages', async () => {
  _resetForTests()
  await assert.rejects(requestLive('00001', day, async () => ({ ok: false, status: 429 }), now), /rate limited/)
  _resetForTests()
  await assert.rejects(requestLive('00001', day, async () => ({ ok: false, status: 503 }), now), /HTTP 503/)
  await assert.rejects(requestLive('ABC', day, async () => ({}), now + 10000), /Invalid train number/)
})

test('timeout does not populate the live cache',async()=>{
  _resetForTests()
  const abort=async()=>{throw new DOMException('Timed out','TimeoutError')}
  await assert.rejects(requestLive('00001',day,abort,now),{name:'TimeoutError'})
  const retry=await requestLive('00001',day,async()=>({ok:true,json:async()=>fixture()}),now+4000)
  assert.equal(retry.cached,false)
})
test('neither zero nor a missing undocumented speed is a measured speed',()=>{
  for(const value of [undefined,0,88]){
    const report=readLive(fixture({speed:value}), '00001',day,now)
    assert.equal(report.speed,undefined)
    assert.equal(report.currentSpeed,undefined)
  }
})
