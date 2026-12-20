import test from 'node:test'
import assert from 'node:assert/strict'
import {trainClass,runningInfo,itinerary,lineType,singleDirection,routeInfo,MONITORING_GROUPS} from './network-config.js'
import {stationEvents} from './live.js'

const route=(a,b)=>routeInfo(['12345',a,b])
test('board boundaries use edges, including reverse direction',()=>{
  for(const [a,b,id] of [['ST','MYG',1],['BH','MYG',1],['MYG','BRC',2],['BRC','PIO',2],['BRC','BJW',2],['BJW','GER',3],['ANND','CBY',3],['PIO','GDA',4],['ANND','GDA',4],['PRTN','EKNR',4],['DB','CTD',4],['VDA','KTNA',3],['VS','PRTN',4],['VS','BRC',2],['BH','DGFJ',1],['ND','MDSA',3],['MYG','DB',4],['CTD','TDRD',4]]){
    assert.deepEqual(route(a,b),{direction:'DOWN',groups:['group-'+id]})
    assert.deepEqual(routeInfo(['01234',b,a]),{direction:'UP',groups:['group-'+id]})
  }
})
test('Pratapnagar services cross at VS and Vadtal belongs to GER',()=>{
  assert.deepEqual(route('BRC','PRTN'),{direction:'UNASSIGNED',groups:['group-2','group-4']})
  assert.deepEqual(route('PRTN','BRC'),{direction:'UNASSIGNED',groups:['group-4','group-2']})
  for(const [a,b] of [['BJW','CYI'],['CYI','BJW']]) assert.deepEqual(route(a,b),{direction:'DOWN',groups:['group-2']})
  for(const [a,b] of [['KBRV','VTL'],['VTL','KBRV']]) assert.deepEqual(route(a,b).groups,['group-3'])
})
test('through legs cover traversed boards and unknown routes never infer direction',()=>{
  assert.deepEqual(route('BH','ANND').groups,['group-1','group-2','group-3'])
  assert.deepEqual(route('GDA','BRC').groups,['group-4','group-2'])
  for(const [a,b] of [['AKV','RAJ'],['MYGL','MKRL']]){
    assert.deepEqual(route(a,b).groups,[])
    assert.deepEqual(route(b,a).groups,[])
  }
  assert.deepEqual(route('XYZ','GDA'),{direction:'UNASSIGNED',groups:[]})
  for(const group of MONITORING_GROUPS)for(const path of group.paths)for(let i=1;i<path.length;i++)assert.deepEqual(route(path[i-1],path[i]).groups,[group.id])
})
test('three train families and explicit unknown fallback',()=>{
  for(const [group,cats] of Object.entries({premium:['Rajdhani','Shatabdi','Vande Bharat','TEJ','Tejas'],express:['Special','TOD','Superfast','Mail/Express','Holiday','Garib Rath','Amrit Bharat'],local:['MEMU','Passenger','EMU','DEMU'],unknown:['Freight',null]}))
    for(const category of cats)assert.equal(trainClass({category}),group)
})
test('listed rake stays bound to dated station response',()=>{
  const train={number:'12345',rake:' SLR A1 B1 ',live_data:{train_no:'12345',startDate:'18 Dec 2026',scheduled_arrival:'2026-12-18T19:00:00+05:30',last_update_isodate:'2026-12-18T19:03:00+05:30'}}
  const events=stationEvents({station:{code:'BRC'},trains:[train]},'BRC')
  assert.equal([...events.values()][0].rake,'SLR A1 B1')
  assert.throws(()=>stationEvents({station:{code:'BH'},trains:[train]},'BRC'))
})

import {readFileSync} from 'node:fs'
test('cross-direction service keeps board sequence without a single UP or DOWN flag',()=>{
  for(const [a,b,id] of [['ANND','CYI',2],['ND','CYI',2],['ND','GDA',4]]){
    const groups=['group-3','group-'+id]
    assert.deepEqual(route(a,b),{direction:'UNASSIGNED',groups})
    assert.deepEqual(route(b,a),{direction:'UNASSIGNED',groups:[...groups].reverse()})
  }
  assert.deepEqual(route('BH','PRTN'),{direction:'UNASSIGNED',groups:['group-1','group-2','group-4']})
  assert.deepEqual(route('PRTN','BH'),{direction:'UNASSIGNED',groups:['group-4','group-2','group-1']})
})
test('every public leg has a board and no duplicate board membership',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('./docs/snapshot.json',import.meta.url)))
  const outside=new Set(snapshot.meta.outside||[])
  assert.deepEqual([...outside].sort(),['ADI','MAN','VTA'])
  for(const leg of snapshot.legs){
    const info=routeInfo(leg)
    if(outside.has(leg[1])||outside.has(leg[2])){ assert.equal(info.groups.length,0,leg[8]); continue }
    assert.ok(info.groups.length,leg[8])
    assert.equal(info.groups.length,new Set(info.groups).size)
    assert.deepEqual(route(leg[2],leg[1]).groups,[...info.groups].reverse())
  }
})

test('double lines use route against conflicting train number parity',()=>{
  for(const [a,b] of [['ST','GER'],['BRC','GDA'],['ANND','GDA'],['VS','BRC']]){
    assert.equal(lineType(['',a,b]),'Double')
    assert.equal(routeInfo(['00002',a,b]).direction,'DOWN')
    assert.equal(routeInfo(['00001',b,a]).direction,'UP')
  }
})
test('single lines use only the final digit, in either travel order',()=>{
  for(const [a,b] of [['BJW','CYI'],['VS','PRTN'],['VDA','KTNA'],['BH','DGFJ'],['ND','MDSA'],['KBRV','VTL'],['ANND','CBY'],['DB','EKNR'],['MYG','DB'],['VS','TDRD']]){
    for(const [x,y] of [[a,b],[b,a]]){
      assert.equal(lineType(['',x,y]),'Single')
      assert.equal(routeInfo(['09190',x,y]).direction,'UP')
      assert.equal(routeInfo(['79439',x,y]).direction,'DOWN')
    }
  }
  for(const value of [null,'','123A','A123']) assert.equal(singleDirection(value),'UNASSIGNED')
})
test('fresh matched VS departure or pass changes section in either direction',()=>{
  const now=1900000000000
  for(const [number,a,b,first,last] of [['09195','BRC','PRTN','UP','DOWN'],['09196','PRTN','BRC','UP','DOWN'],['09196','BH','PRTN','DOWN','UP']]){
    const l=[number,a,b]
    assert.equal(lineType(l),'Mixed')
    assert.ok(itinerary(a,b).includes('VS'))
    const report=code=>({number,stamp:now,latest:{code,event:'departed',at:now},rows:[{code,dep:now,depObserved:true}]})
    const vs=report('VS')
    assert.equal(runningInfo(l,report(a),now).direction,first)
    assert.equal(runningInfo(l,vs,now).direction,last)
    assert.equal(runningInfo(l,vs,now).line,b==='PRTN'?'Single':'Double')
    const arrival={...vs,latest:{...vs.latest,event:'arrived'},rows:[{code:'VS',arr:now,arrObserved:true,stops:true}]}
    for(const r of [undefined,arrival,{...vs,number:'99999'},{...vs,cancelled:true},{...vs,diverted:true},{...vs,rows:[]},{...vs,rows:vs.rows.concat(vs.rows)}]) assert.equal(runningInfo(l,r,now).direction,'UNASSIGNED')
    assert.equal(runningInfo(l,vs,now+1800001).direction,'UNASSIGNED')
    arrival.rows[0].stops=false
    assert.equal(runningInfo(l,arrival,now).direction,last)
  }
})
