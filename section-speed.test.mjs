import test from 'node:test'
import assert from 'node:assert/strict'
import {averageKmh, checkedDistances, performanceFor} from './sim.js'

const day = 20000, start = 86340, end = 87360
const ms = sec => (day*86400-19800+sec)*1000
const leg = ['00001','AAA','BBB',start,end,300,127,1,'AAA-BBB','','','','halt','TR']
const distances = new Map([['AAA-BBB',15]])
const a = {code:'AAA',schDep:ms(start),dep:ms(start+720),depObserved:true,stops:true}
const b = {code:'BBB',schArr:ms(end),arr:ms(end+300),arrObserved:true,
  schDep:ms(end+300),dep:ms(end+780),depObserved:true,stops:true}
const run = (overrides={},km=distances) => performanceFor([leg],km,{
  number:leg[0],date:new Date(day*86400000).toISOString().slice(0,10), rows:[a,b], ...overrides
},day)

test('midnight crossing, arrival delay +12 to +5, dwell excluded',()=>{
  const {latest:s,halt} = run()
  assert.equal(s.avg,90)
  assert.equal(s.actual,600)
  assert.equal(s.gain,420)
  assert.equal(s.recovery,420)
  assert.equal(halt.excess,180)
  assert.equal(halt.actual,480)
})
test('loss, early arrival and actual delay recovery are distinct',()=>{
  const late = run({rows:[{...a,dep:ms(start)},b]}).latest
  assert.equal(late.recovery,-300)
  const early = run({rows:[a,{...b,arr:ms(end-60)}]}).latest
  assert.equal(early.gain,780)
  assert.equal(early.recovery,720)
})
test('only observed events on matching undiverted service count',()=>{
  for(const flags of [{old:true},{cancelled:true},{diverted:true},{date:'2000-01-01'},{number:'00002'},
      {rows:[a,a,b]},{rows:[b,a]},{rows:[a,{code:'CCC',stops:true},b]},
      {rows:[a,{...b,arrObserved:false}]},{rows:[a,{...b,arr:a.dep}]},
      {rows:[{...a,schDep:ms(start+86400)},b]}]) assert.equal(run(flags).latest,undefined)
  assert.equal(run({rows:[a,{code:'CCC',stops:false},b]}).latest.avg,90)
  assert.equal(run({rows:[a,{...b,depObserved:false}]}).halt,undefined)
})
test('missing km preserves times, invalid intervals never display speed',()=>{
  const {latest:s} = run({},new Map())
  assert.equal(s.avg,null)
  assert.equal(s.scheduledAvg,null)
  assert.equal(s.gain,420)
  for(const pair of [[0,60],[15,0],[15,-60],[15,5],[NaN,600],[15,Infinity]])
    assert.equal(averageKmh(...pair),null)
})
test('path needs anchored geometry and independent distance agreement',()=>{
  const stations = {ANND:[0,0],BRC:[0,.32],XYZ:[0,.32]}
  const check = (path,key='ANND-BRC') => checkedDistances({stations,paths:{[key]:path}}).size
  const path = [stations.ANND,[0,.16],stations.BRC]
  assert.equal(check(path),1)
  assert.equal(check(path,'ANND-XYZ'),0)
  assert.equal(check([stations.ANND,stations.BRC]),0)
  assert.equal(check([[0,.01],...path.slice(1)]),0)
  assert.equal(check([path[0],[1,.16],path[2]]),0)
})
