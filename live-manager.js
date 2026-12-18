import { requestLive, readLive, reportKey, PROVIDER } from './live.js?v=super1'

export class LiveDataManager {
  constructor() {
    this.reports = new Map()
    this.pending = new Map()
    this.backoffUntil = 0
    this.lastSuccess = null
  }

  async request(number, istDay, variant = '', provider = PROVIDER) {
    const key = reportKey(number, istDay, provider, variant)
    if (this.pending.has(key)) return this.pending.get(key)
    if (Date.now() < this.backoffUntil) return { unavailable: true, reason: 'Temporary live-data backoff' }
    const promise = (async () => {
      try {
        const result = await requestLive(number, istDay, fetch, Date.now(), provider, variant)
        const report = readLive(result.raw, number, istDay)
        const entry = { key, report, cached: result.cached, at: result.at }
        this.reports.set(key, entry)
        if (this.reports.size > 30) this.reports.delete(this.reports.keys().next().value)
        if (!entry.cached) this.lastSuccess = entry.at
        return entry
      } catch (error) {
        if (/429|busy|rate limited/i.test(error.message)) this.backoffUntil = Date.now() + 30_000
        return { unavailable: true, reason: error.message }
      } finally {
        this.pending.delete(key)
      }
    })()
    this.pending.set(key, promise)
    return promise
  }

  get(number, istDay, variant = '', provider = PROVIDER) {
    return this.reports.get(reportKey(number, istDay, provider, variant)) || null
  }

  stats() {
    const reports = [...this.reports.values()].map(v => v.report)
    const old = r => Date.now() - r.stamp > 30 * 60_000
    const valid = reports.filter(r => !old(r) && !r.cancelled && r.latest).length
    const stale = reports.filter(old).length
    return { valid, stale, lastSuccess: this.lastSuccess }
  }
}

// Only measured, recent events with a matched timetable count toward RT.
export function boardRT(rows){
  const valid=rows.filter(r=>Number.isFinite(r.diff))
  const rt=valid.filter(r=>r.diff<=0).length
  return valid.length?'RT '+Math.round(100*rt/valid.length)+'% ('+rt+'/'+valid.length+')':'RT — (0/0)'
}
export function nextCheck(rows,now){
  const rank=r=>(r.delay>0?2:0)+(r.premium?1:0)
  return rows.filter(r=>!r.blocked && (!r.tried || now-r.tried>=60000))
    .sort((a,b)=>rank(b)-rank(a)||(a.tried||0)-(b.tried||0)||a.n.localeCompare(b.n))[0]
}

// Track changes to scheduled membership only. Reset across pauses and clock jumps.
export class ScheduleChanges {
  constructor(){this.previous=null;this.events=[]}
  update(current,now){
    if(!this.previous||now<this.time||now-this.time>90000) this.events=[]
    else {
      for(const [id,r] of current) if(!this.previous.has(id)) this.events.unshift({...r,at:now,action:'In'})
      for(const [id,r] of this.previous) if(!current.has(id)) this.events.unshift({...r,at:now,action:'Out'})
    }
    this.time=now
    this.previous=current
    this.events=this.events.filter(e=>now-e.at<600000).slice(0,200)
  }
}

// A local, user-selected file is independent of the public API. Each refresh
// replaces the complete input. Missing or invalid records never become actuals.
export function localReports(input,now){
  if(!Array.isArray(input?.trains)||input.trains.length>1000) throw Error('Invalid trains list')
  const entries=new Map()
  for(const t of input.trains){
    const date=t?.start_date, n=t?.train_number, day=Date.parse(date+'T00:00:00Z')/86400000
    if(typeof n!=='string'||!/^\d{5}$/.test(n)||!Number.isInteger(day)||
       new Date(day*86400000).toISOString().slice(0,10)!==date||
       !Array.isArray(t.days_schedule)||!t.days_schedule.length||t.days_schedule.length>500||
       !Number.isFinite(Date.parse(t.lastUpdateIsoDate))||Date.parse(t.lastUpdateIsoDate)>now||
       t.data!=null||t.eta===true) throw Error('Invalid local report')
    for(const row of t.days_schedule){
      if(!/^[A-Z0-9]{1,8}$/.test(row?.station_code||'')||typeof row.station_code!=='string'||
          row.eta===true||String(row.source).toLowerCase()==='eta') throw Error('Invalid local event')
      for(const field of ['actual_arrival_tm','actual_departure_tm','sch_arrival_tm','sch_departure_tm']){
        const v=row[field]
        if(v!=null&&(!Number.isSafeInteger(v)||v<1e12||v>4e12)) throw Error('Expected epoch milliseconds')
      }
    }
    const key=reportKey(n,day,PROVIDER,t.variant??'TR')
    if(entries.has(key)) throw Error('Duplicate service')
    entries.set(key,{key,day,status:'ok',report:readLive(t,n,day,now)})
  }
  return entries
}
