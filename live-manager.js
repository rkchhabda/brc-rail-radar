import { requestLive, readLive, reportKey, PROVIDER, isoDate } from './live.js?v=super1'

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

// Desktop bridge for user-prepared CSV. This is not a native ICMS schema.
const fields='train_number,origin_date,station,event,scheduled_ist,actual_ist'
const dayMs=86400000, offset=19800000
const stampIST=t=>new Date(t+offset).toISOString().slice(0,19).replace('T',' ')
function parseStamp(s){
  if(!/^\d{4}-\d\d-\d\d [0-2]\d:[0-5]\d(:[0-5]\d)?$/.test(s)) return NaN
  const full=s.length===16?s+':00':s
  const t=Date.parse(full.replace(' ','T')+'+05:30')
  return Number.isFinite(t)&&stampIST(t)===full?t:NaN
}
function eventsFor(legs){
  const index=new Map()
  for(const l of legs){
    const [n,a,b,start,end]=l
    for(const [station,event,time] of [[a,'DEP',start],[b,l[12]==='pass'?'PASS':'ARR',end]]){
      const k=[n,station,event,time].join('/')
      if(!index.has(k)) index.set(k,{n,station,event,time,variants:new Map()})
      const v=index.get(k).variants
      v.set(l[13]??'',(v.get(l[13]??'')||0)|l[6])
    }
  }
  for(const {n,station,event,time} of index.values()){
    if(event==='PASS') index.delete([n,station,'DEP',time].join('/'))
  }
  return index
}
function variantsAt(point,day){
  const mask=1<<new Date(day*dayMs).getUTCDay()
  return [...(point?.variants||[])].filter(([,days])=>days&mask).map(([v])=>v)
}
export function movementTemplate(legs,day){
  const lines=[]
  for(const p of eventsFor(legs).values()){
    const origin=day-Math.floor(p.time/86400)
    if(!/^\d{5}$/.test(p.n)||!/^[A-Z0-9]{1,8}$/.test(p.station)||variantsAt(p,origin).length!==1) continue
    const scheduled=stampIST(origin*dayMs+p.time*1000-offset)
    lines.push([p.n,isoDate(origin),p.station,p.event,scheduled,''])
  }
  lines.sort((a,b)=>a[4].localeCompare(b[4])||a[0].localeCompare(b[0]))
  return [fields,...lines.map(l=>l.join(','))].join('\r\n')+'\r\n'
}
export function movementCSV(text,legs,now=Date.now()){
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
  const cols=line=>line.split(',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1').trim())
  if(cols(lines.shift()).join(',')!==fields) throw Error('Use the CSV template headings')
  if(lines.length>50001) throw Error('Too many CSV rows')
  const index=eventsFor(legs), services=new Map(), rejected=[]
  let accepted=0, blank=0
  for(const [i,line] of lines.entries()){
    if(!line.trim()) continue
    const reject=why=>rejected.push('Row '+(i+2)+' · '+why)
    const cells=cols(line)
    if(cells.length!==6){reject('Expected six columns');continue}
    const [n,date,code,type,plan,actual]=cells
    if(!actual){blank++;continue}
    const day=Date.parse(date+'T00:00:00Z')/dayMs
    if(!/^\d{5}$/.test(n)||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isInteger(day)||isoDate(day)!==date){
      reject('Check five-digit number and origin date');continue
    }
    const tt=parseStamp(plan), at=parseStamp(actual)
    if(!Number.isFinite(tt)||!Number.isFinite(at)||at>now||at<day*dayMs-offset){
      reject('Invalid IST date or future actual');continue
    }
    const variants=variantsAt(index.get([n,code,type,(tt+offset-day*dayMs)/1000].join('/')),day)
    if(variants.length!==1){reject('No unique dated timetable match');continue}
    const key=reportKey(n,day,PROVIDER,variants[0])
    if(!services.has(key)) services.set(key,{number:n,date,variant:variants[0],events:[]})
    services.get(key).events.push({code,type,tt,at,row:i+2})
  }
  const trains=[]
  for(const {number,date,variant,events} of services.values()){
    const rows=new Map()
    events.sort((a,b)=>a.tt-b.tt||a.type.localeCompare(b.type))
    let last=0, conflict=false
    for(const {code,type,tt,at} of events){
      const row=rows.get(code)||{station_code:code,stops:type!=='PASS'}
      const part=type==='DEP'?'departure':'arrival'
      if(at<last||row['actual_'+part+'_tm']!=null||row.stops!==(type!=='PASS')||
         (rows.has(code)&&[...rows.keys()].at(-1)!==code) ||
         (part==='arrival'&&row.actual_departure_tm!=null)){conflict=true;break}
      row['actual_'+part+'_tm']=at
      row['sch_'+part+'_tm']=tt
      rows.set(code,row)
      last=at
    }
    if(conflict){
      for(const e of events) rejected.push('Row '+e.row+' · Conflicting service withheld')
      continue
    }
    accepted+=events.length
    trains.push({train_number:number,start_date:date,variant,lastUpdateIsoDate:new Date(last).toISOString(),days_schedule:[...rows.values()]})
  }
  return {reports:localReports({trains},now),accepted,blank,rejected}
}
