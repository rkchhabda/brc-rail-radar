import test from 'node:test'
import assert from 'node:assert/strict'
import {boardRT,nextCheck,ScheduleChanges,localReports} from './live-manager.js'
import {routeInfo} from './network-config.js'
import {legState} from './sim.js'
import {readFileSync} from 'node:fs'

test('on time includes early, excludes missing and handles empty sample',()=>{
  assert.equal(boardRT([{diff:null},{}]),'RT — (0/0)')
  assert.equal(boardRT([-1,0,1,null].map(diff=>({diff}))),'RT 67% (2/3)')
})
test('suggest one delayed or premium run, respecting cooldown',()=>{
  const rows=[{n:'1'},{n:'2',premium:true},{n:'3',delay:5},{n:'4',delay:3,premium:true,blocked:true}]
  assert.equal(nextCheck(rows,200000).n,'3')
  rows[2].tried=199000
  assert.equal(nextCheck(rows,200000).n,'2')
  assert.equal(nextCheck([],200000),undefined)
})
test('changes do not invent entries on first load or clock jump',()=>{
  const log=new ScheduleChanges(), item=new Map([['x',{n:'12345',board:'group-1'}]])
  log.update(item,1000)
  assert.equal(log.events.length,0)
  log.update(new Map(),2000)
  log.update(item,3000)
  assert.deepEqual(log.events.map(x=>x.action),['In','Out'])
  log.update(new Map(),130000)
  assert.equal(log.events.length,0)
})
test('local observations must be dated, unique and separate from predictions',()=>{
  const now=Date.parse('2026-12-19T14:00:00+05:30')
  const t={train_number:'09125',start_date:'2026-12-19',lastUpdateIsoDate:new Date(now).toISOString(),days_schedule:[{station_code:'VS',actual_departure_tm:now-1000}]}
  const read=(...trains)=>localReports({trains},now)
  assert.equal([...read(t).values()][0].report.latest.code,'VS')
  assert.throws(()=>read(t,t))
  for(const extra of [{start_date:'2026-02-30'},{eta:true},{train_number:9125},{lastUpdateIsoDate:'garbage'},{days_schedule:[{station_code:'VS',eta:true}]}]) assert.throws(()=>read({...t,...extra}))
})
test('simulated full day across IST midnight, no API, bounded schedule history',()=>{
  const {legs:all,meta}=JSON.parse(readFileSync(new URL('./docs/snapshot.json',import.meta.url)))
  // Legs beyond GER towards Ahmedabad are display only (meta.outside) and belong to no board.
  const legs=all.filter(l=>!meta.outside?.some(c=>c===l[1]||c===l[2]))
  const log=new ScheduleChanges()
  let ins=0,outs=0
  for(let minute=0;minute<=1440;minute++){
    const ms=Date.parse('2026-12-18T12:00:00+05:30')+minute*60000
    const sec=ms/1000+19800, membership=new Map()
    for(const l of legs){
      const run=legState(l,Math.floor(sec/86400),sec%86400)
      if(!run) continue
      const {groups}=routeInfo(l)
      assert.ok(groups.length)
      for(const board of groups) membership.set([l[0],run.originDay,l[13],board].join('/'),{n:l[0],board})
    }
    log.update(membership,ms)
    assert.ok(log.events.length<=200)
    for(const e of log.events){
      assert.ok(ms-e.at<600000)
      if(e.at===ms) e.action==='In'?ins++:outs++
    }
  }
  assert.ok(ins>0 && outs>0)
})
