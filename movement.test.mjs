import test from 'node:test'
import assert from 'node:assert/strict'
import {movementTemplate,movementCSV} from './live-manager.js'
import {readFileSync} from 'node:fs'
const {legs}=JSON.parse(readFileSync(new URL('./docs/snapshot.json',import.meta.url)))
const date='2026-12-18', day=Date.parse(date)/86400000, now=Date.parse(date+'T17:12:00+05:30')
const template=movementTemplate(legs,day)
const [header]=template.split('\r\n')
const a='79439,2026-12-18,BRC,DEP,2026-12-18 16:55,2026-12-18 16:58'
const b='79439,2026-12-18,BJW,ARR,2026-12-18 17:09,2026-12-18 17:10'
const parse=(...rows)=>movementCSV([header,...rows].join('\n'),legs,now)
test('template has no actuals and produces no simulated reports',()=>{
  const r=movementCSV(template,legs,now)
  assert.ok(r.blank>1000)
  assert.equal(r.reports.size,0)
  assert.equal(r.rejected.length,0)
})
test('dated observations in either order, with BOM and quotes',()=>{
  const r=movementCSV(['\uFEFF'+header,b,a.replace('79439','"79439"')].join('\r\n'),legs,now)
  assert.equal(r.accepted,2)
  assert.equal(r.reports.size,1)
  const report=[...r.reports.values()][0].report
  assert.equal(report.latest.code,'BJW')
  assert.equal(report.latest.at-report.rows[1].schArr,60000)
  assert.equal(report.stamp,report.latest.at)
})
test('bad rows excluded with line numbers',()=>{
  const r=parse(a,b.replace('BJW','BO'),b.replace('17:10','17:15'),b.replace('17:09','17:08'),b.replace('79439','9439'),b.replace('17:10','25:11'))
  assert.equal(r.accepted,1)
  assert.equal(r.rejected.length,5)
  assert.ok(r.rejected[0].startsWith('Row 3'))
  assert.throws(()=>movementCSV('bad',legs,now))
})
test('conflicts quarantine the run',()=>{
  assert.equal(parse(a,a,b).reports.size,0)
  assert.equal(parse(a,b.replace('17:10','16:57')).reports.size,0)
})
test('previous-day origin remains intact after IST midnight',()=>{
  const fixture=[['00123','AAA','BBB',86100,86700,0,127,1,'AAA-BBB','','','','pass','TR']]
  const t=movementTemplate(fixture,day)
  assert.ok(t.includes('00123,2026-12-17,BBB,PASS,2026-12-18 00:05:00,'))
  const r=movementCSV(t.replace('00:05:00,','00:05:00,2026-12-18 00:08'),fixture,now)
  assert.equal([...r.reports.values()][0].report.date,'2026-12-17')
  assert.equal([...r.reports.values()][0].report.old,true)
})
