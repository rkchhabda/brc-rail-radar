import test from 'node:test'
import assert from 'node:assert/strict'
import {readLive, classifyDelay, requestLive, reportKey, _resetForTests} from './live.js?v=1e1'
import {LiveDataManager} from './live-manager.js?v=1e1'

const now = Date.parse('2026-12-18T00:10:00+05:30')
const day = Date.parse('2026-12-17') / 86400000
const sample = (rows, extra={}) => ({
  start_date: '2026-12-17', lastUpdateIsoDate: new Date(now).toISOString(),
  days_schedule: rows, ...extra
})
const parse = (...args) => readLive(sample(...args), '00001', day, now)
const departure = {station_code:'AAA', actual_departure_tm:(now-900000)/1000,delay_in_departure:0}
const arrival = {station_code:'BBB',actual_arrival_tm:now-60000,delay_in_arrival:7}

test('mixed units across IST midnight, repeated visits and unsorted rows',()=>{
  const r=parse([arrival,departure,{...arrival,actual_arrival_tm:now-80000}])
  assert.equal(r.latest.at,now-60000)
  assert.equal(r.rows[1].dep,now-900000)
  assert.equal(classifyDelay(r),'late-10')
})
test('ETA, invalid departure and missing station are never observations for latest',()=>{
  const r=parse([{...arrival, actual_departure_tm:now-90000},{...departure,source:'ETA',actual_departure_tm:now},{actual_departure_tm:now}])
  assert.equal(r.rows[0].depObserved,false)
  assert.equal(r.latest.event,'arrived')
})
test('coordinates, distance and undocumented numbers cannot establish measured speed',()=>{
  const r=parse([departure],{lat:22,lng:73,distance:4,speed:112})
  assert.equal(r.speed,undefined)
  assert.equal(classifyDelay(r),'right')
})
test('missing delay, stale and cancelled observations are distinct',()=>{
  assert.equal(classifyDelay(parse([{...arrival,delay_in_arrival:null}])), 'no-report')
  assert.equal(classifyDelay(parse([departure],{cancelled:true})), 'cancelled')
  assert.equal(classifyDelay({...parse([departure]),old:true}), 'no-report')
})
test('cache identity includes provider, date and service variant',()=>{
  const key = reportKey('00001',day,'wimt','A')
  for(const args of [['00001',day,'other','A'],['00001',day+1,'wimt','A'],['00001',day,'wimt','B']])
    assert.notEqual(reportKey(...args),key)
})
test('unsupported provider does not contact the network',async()=>{
  let calls=0
  await assert.rejects(requestLive('00001',day,()=>calls++,now,'unverified'),/Unverified/)
  assert.equal(calls,0)
})
test('wrong run cannot poison the cache and a variant cannot reuse another result',async()=>{
  _resetForTests()
  let calls=0
  const fetch=async()=>({ok:true,json:async()=>sample([arrival],{train_number:++calls===1?'00002':'00001'})})
  await assert.rejects(requestLive('00001',day,fetch,now,'wimt','A'),/different train/)
  for (const [i,variant] of ['A','B'].entries())
    assert.equal((await requestLive('00001',day,fetch,now+4000*(i+1),'wimt',variant)).cached,false)
  assert.equal(calls,3)
})
test('parallel clicks share a request and another date cannot access the result',async t=>{
  _resetForTests()
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;return {ok:true,json:async()=>sample([arrival],{lastUpdateIsoDate:new Date().toISOString()})}})
  const manager=new LiveDataManager()
  await Promise.all([manager.request('00001',day,'A'),manager.request('00001',day,'A')])
  assert.equal(calls,1)
  assert.ok(manager.get('00001',day,'A')?.report)
  assert.equal(manager.get('00001',day+1,'A'),null)
  assert.equal(manager.get('00001',day,'B'),null)
})
