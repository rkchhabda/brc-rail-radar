import test from 'node:test'
import assert from 'node:assert/strict'
import {performanceSummary,durationMatch} from './sim.js'
import {historySeries,delayHistory,_resetForTests} from './live.js'

const a={n:'00001',day:100,variant:'TR',groups:['group-1','group-2'],fresh:true,segment:{gain:420,recovery:300}}
const b={...a,day:101,groups:['group-3'],segment:{gain:-120,recovery:-120}}
const c={...a,n:'00002',groups:[],segment:null,fresh:false}
test('distinct dated services, overlapping groups and uncovered runs',()=>{
  const items=[a,a,b,c],x=performanceSummary(items)
  assert.equal(x.rows.length,3)
  assert.equal(x.matched,2)
  assert.equal(x.gain,420)
  assert.equal(x.loss,120)
  assert.equal(x.recovered,300)
  assert.equal(x.added,120)
  assert.equal(x.missing,1)
  for(const id of a.groups) assert.equal(performanceSummary(items,id).matched,1)
  assert.equal(performanceSummary(items,'other').loss,null)
  assert.equal(performanceSummary(items,'group-4').rows.length,0)
})
test('cross-check is specific to station, number and dwell duration',()=>{
  assert.equal(durationMatch('12655',{code:'AKV',scheduled:120},true),true)
  assert.equal(durationMatch('12655',{code:'AKV',scheduled:180},true),false)
  assert.equal(durationMatch('12655',{code:'BRC',scheduled:120},true),false)
})
const now=Date.parse('2026-12-18T19:00:00+05:30')
const sample={data:{train_info:{train_number:'12655'},history_by_station:{BRC:
  [['12',10],['10',0],['13',null],['14',-1],['15',5],['15',6],['19',1],['99',1]].map(([day,delay_min])=>({date:'2026-12-'+day,delay_min}))}}}
test('history excludes invalid, duplicate, future and missing readings and preserves zero',()=>{
  assert.deepEqual(historySeries(sample,'12655',now).get('BRC'),[['2026-12-10',0],['2026-12-12',10]])
  assert.throws(()=>historySeries(sample,'12656',now))
  assert.throws(()=>historySeries({},'12655',now))
})
test('one request per train, cached history, provider errors',async()=>{
  _resetForTests()
  let calls=0
  const mock=async()=>{calls++;return {ok:true,json:async()=>sample}}
  await delayHistory('12655',mock,now)
  await delayHistory('12655',mock,now+60000)
  assert.equal(calls,1)
  await assert.rejects(delayHistory('11111',async()=>({ok:false,status:429}),now+70000),/429/)
})
