import test from 'node:test'
import assert from 'node:assert/strict'
import {stationBoard} from './sim.js'
import {stationEvents,stationLookup,boardReading,hubs,_resetForTests} from './live.js'

const origin=Date.UTC(2026,11,31)/86400000
const iso=s=>Date.parse('2027-01-01T00:'+s+':00+05:30')
const now=iso('08')
const e={origin,number:'12345',type:'arr',abs:(origin+1)*86400}
const item={train_no:e.number,startDate:'31 Dec 2026',last_update_isodate:'2027-01-01T00:07:00+05:30',
  scheduled_arrival:'2027-01-01T00:00:00+05:30',scheduled_departure:'2027-01-01T00:05:00+05:30',
  arrived:true,departed:false,actArr:'00:06, 1 Jan',actDep:'00:11, 1 Jan',platform:'2'}
const raw=(patch={})=>({station:{code:'ANND'},trains:[{number:e.number,live_data:{...item,...patch}}]})
const read=(patch={},event=e,at=now)=>boardReading(event,'ANND',stationEvents(raw(patch),'ANND'),null,at)
test('cross-midnight board retains service day, includes tomorrow, respects weekday mask',()=>{
  const legs=[['12345','GDA','ANND',86000,86400,300,127],['12346','ANND','BRC',120,480,0,127],['12347','ANND','BRC',120,480,0,0]]
  assert.deepEqual(stationBoard(legs,'ANND',origin,86300).map(r=>r.origin),[origin,origin+1])
  assert.equal(stationBoard(legs,'GDA',origin+1,60,3600,3600)[0].origin,origin)
})
test('actual arrival and expected departure use independent flags across New Year',()=>{
  assert.equal(read().actual,iso('06'))
  assert.equal(read().delta,6)
  const dep=read({},{...e,type:'dep',abs:e.abs+300})
  assert.equal(dep.expected,iso('11'))
  assert.equal(dep.actual,undefined)
  assert.equal(read({arrived:false}).actual,undefined)
  assert.equal(read({actArr:'00:10, 1 Jan'}).actual,undefined)
})
test('reject wrong station, train, origin date, TT time, duplicate and stale entries',()=>{
  assert.throws(()=>stationEvents(raw(),'GDA'))
  for (const patch of [{train_no:'11111'},{startDate:'1 Jan 2027'},{scheduled_arrival:item.scheduled_departure},{cancelled:true},{diverted:true},{last_update_isodate:'invalid'}])
    assert.equal(read(patch).actual,undefined)
  assert.equal(read({},e,iso('42')).state,'Stale')
  const d=raw();d.trains.push(d.trains[0])
  assert.equal(boardReading(e,'ANND',stationEvents(d,'ANND'),null,now).actual,undefined)
})
test('only explicit matching pass observations qualify',()=>{
  const report={date:'2026-12-31',stamp:now,number:e.number,rows:[{code:'ANND',stops:false,schArr:iso('00'),arrObserved:true,arr:iso('06')}]}
  assert.equal(boardReading({...e,type:'pass'},'ANND',null,report,now).actual,iso('06'))
  assert.equal(boardReading(e,'ANND',null,report,now).actual,undefined)
})
test('station request scope, per-window cache, spacing and HTTP errors',async()=>{
  _resetForTests()
  assert.deepEqual(Object.keys(hubs),['BRC','BH','ANND','GDA'])
  let count=0
  const mock=async(url,o)=>{
    count++
    assert.deepEqual(JSON.parse(o.body),{station:'ANND',hrs:3})
    return {ok:true,json:async()=>raw()}
  }
  await stationLookup('ANND',3,mock,now)
  await stationLookup('ANND',3,mock,now+1)
  await assert.rejects(stationLookup('GDA',3,mock,now+2),/Wait/)
  await assert.rejects(stationLookup('GDA',6,async()=>({ok:false,status:429}),now+5000),/429/)
  await assert.rejects(stationLookup('XYZ',1,mock,now+9000),/Invalid/)
  assert.equal(count,1)
})
