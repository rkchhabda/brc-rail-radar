import test from 'node:test'
import assert from 'node:assert/strict'
import {trainClass,routeInfo,MONITORING_GROUPS} from './network-config.js'
import {stationEvents} from './live.js'

const route=(a,b)=>routeInfo(['12345',a,b])
test('board boundaries use edges, including reverse direction',()=>{
  for(const [a,b,id] of [['ST','MYG',1],['BH','MYG',1],['MYG','BRC',2],['BRC','PIO',2],['BRC','BJW',2],['BJW','GER',3],['ANND','CBY',3],['PIO','GDA',4],['ANND','GDA',4],['PRTN','EKNR',4],['DB','CTD',4],['CTD','TDRD',4]]){
    assert.deepEqual(route(a,b),{direction:'DOWN',groups:['group-'+id]})
    assert.deepEqual(route(b,a),{direction:'UP',groups:['group-'+id]})
  }
})
test('through legs cover traversed boards and unknown routes never infer direction',()=>{
  assert.deepEqual(route('BH','ANND').groups,['group-1','group-2','group-3'])
  assert.deepEqual(route('GDA','BRC').groups,['group-2','group-4'])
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

import {parseRegister} from './network-config.js'
test('block register preserves status and cross-midnight IST times, rejects bad or duplicate rows',()=>{
  const header='board,from,to,direction,start_ist,end_ist,status,reference\n'
  const row='1,BH,MYG,UP,2026-12-18 23:40,2026-12-19 00:20,Proposed,EXAMPLE'
  const [r]=parseRegister(header+row)
  assert.equal(r.end-r.start,40*60000)
  assert.equal(r.status,'Proposed')
  assert.equal(r.board,'group-1')
  for(const bad of [row+'\n'+row,row.replace('UP','XX'),row.replace('12-18','02-30'),row.replace('12-19','12-18')]) assert.throws(()=>parseRegister(header+bad))
})
