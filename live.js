// User-initiated live train reports via Loko (https://loko.devh.in/docs).
// Loko terms: call only when a person acts; no polling, scraping or server-side automation;
// at most 4 requests/second. This module therefore has no timers. Each request comes from
// one click, is cached for 60 s and spaced at least 3 s from the previous one.
// "Refresh live" (live-monitor.js) reads the live map once and seven station feeds, 3.5 s apart, per press, at most once a minute.
// Automatic refresh needs Loko's written partner approval first (https://loko.devh.in/contact).
// Reports come from passenger apps (Where Is My Train by default). They are unofficial and
// never alter the scheduled simulation.
export const ENDPOINT = 'https://lokox.devh.in/api/v1/train/live/status'
export const PROVIDER = 'wimt'
const CACHE_MS = 60_000, SPACING_MS = 3_000, OLD_MIN = 30
const cache = new Map()
let last = 0

export const isoDate = istDay => new Date(istDay * 86400_000).toISOString().slice(0, 10)

// Keep distinct services separate even when the upstream request only accepts a number.
export function reportKey(number, istDay, provider = PROVIDER, variant = '') {
  return JSON.stringify([provider, String(number), istDay, variant])
}
export async function requestLive(number, istDay, fetchImpl = fetch, now = Date.now(), provider = PROVIDER, variant = '') {
  if (provider !== PROVIDER) throw new Error('Unverified live provider')
  if (!/^\d{5}$/.test(number)) throw new Error('Invalid train number')
  const date = isoDate(istDay), key = reportKey(number, istDay, provider, variant)
  const hit = cache.get(key)
  if (hit && now - hit.at < CACHE_MS) return { raw: hit.raw, cached: true, at: hit.at }
  if (now - last < SPACING_MS) throw new Error('Please wait a few seconds before checking again')
  last = now
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ train_number: number, date, provider: PROVIDER }),
    signal: AbortSignal.timeout(12_000), referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store'
  })
  if (res.status === 429) throw new Error('Live service is busy (rate limited); try again shortly')
  if (!res.ok) throw new Error('No live report available (HTTP ' + res.status + ')')
  const raw = await res.json()
  // Validate before caching so a mismatched response cannot poison the next check.
  readLive(raw, number, istDay, now)
  cache.set(key, { raw, at: now })
  if (cache.size > 30) cache.delete(cache.keys().next().value)
  return { raw, cached: false, at: now }
}

const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : undefined)
const epoch = v => { const n = num(v); return n ? (n > 1e12 ? n : n * 1000) : undefined }

// Normalise and validate a report. Throws when it does not belong to the requested run.
export function readLive(raw, number, istDay, now = Date.now()) {
  const o = raw && typeof raw === 'object' ? (raw.data && typeof raw.data === 'object' ? raw.data : raw) : null
  if (!o || !Array.isArray(o.days_schedule) || !o.days_schedule.length) throw new Error('No live report for this run')
  const date = isoDate(istDay), dmy = date.split('-').reverse().join('-')
  if (o.start_date && o.start_date !== date && o.start_date !== dmy) throw new Error('Report is for a different run date')
  if (o.train_number && String(o.train_number) !== number) throw new Error('Report is for a different train')
  const stamp = Date.parse(o.lastUpdateIsoDate || o.modified_at || '')
  if (!Number.isFinite(stamp) || stamp > now + 2 * 60_000) throw new Error('Report has no valid update time')
  const cancelled = o.cancelled === true || o.is_cancelled === true || o.status === 'CANCELLED'
  const rows = o.days_schedule.filter(r => r && typeof r === 'object').map(r => {
    const observed = t => t !== undefined && String(r.source).toLowerCase() !== 'eta' &&
      r.eta !== true && t <= stamp && t <= now
    const aa = epoch(r.actual_arrival_tm), dep = epoch(r.actual_departure_tm)
    const ad = dep !== undefined && aa !== undefined && dep < aa ? undefined : dep
    return {
      code: String(r.station_code || r.stationCode || '').toUpperCase(),
      stops: r.stops !== false,
      schArr: epoch(r.sch_arrival_tm), schDep: epoch(r.sch_departure_tm),
      arr: aa, dep: ad,
      arrObserved: observed(aa), depObserved: observed(ad),
      delayArr: num(r.delay_in_arrival), delayDep: num(r.delay_in_departure),
      platform: r.platform ? String(r.platform) : undefined, current: r.curStn === true
    }
  })
  const cur = String(o.curStn || '').toUpperCase()
  let latest = null
  for (const r of rows) {
    if (!r.code || cancelled) continue
    // A response may contain repeated visits or rows out of chronological order.
    if (r.arrObserved && (!latest || r.arr > latest.at))
      latest = { code: r.code, event: 'arrived', at: r.arr, delay: r.delayArr }
    if (r.depObserved && (!latest || r.dep >= latest.at))
      latest = { code: r.code, event: 'departed', at: r.dep, delay: r.delayDep }
  }
  const ageMin = Math.max(0, (now - stamp) / 60_000)
  return {
    number, date, stamp, ageMin, diverted: o.diverted === true || o.is_diverted === true || o.status === 'DIVERTED', old: ageMin > OLD_MIN, cancelled, eta: o.eta === true,
    current: cur || rows.find(r => r.current)?.code || null, next: o.pitstop_next_to_curstn?.station_code || null,
    source: o.source_station || null, destination: o.destination_station || null, latest, rows
  }
}

export function _resetForTests() { cache.clear(); last = 0 }

export function classifyDelay(report) {
  if (!report || report.old) return 'no-report'
  if (report.cancelled) return 'cancelled'
  const delay = report.latest?.delay
  if (!Number.isFinite(delay)) return 'no-report'
  if (delay <= 0) return 'right'
  if (delay <= 10) return 'late-10'
  if (delay <= 30) return 'late-30'
  return 'late-31'
}

export const hubs = {BRC:'Vadodara',BH:'Bharuch',ANND:'Anand',GDA:'Godhra'}
export async function stationLookup(code, hours, fetchImpl=fetch, now=Date.now()) {
  if (!Object.hasOwn(hubs,code) || ![1,3,6].includes(hours)) throw new Error('Invalid station or window')
  const key = 'station/'+code+'/'+hours
  const hit = cache.get(key)
  if (hit && now-hit.at < CACHE_MS) return hit
  if (now-last < SPACING_MS) throw new Error('Wait a few seconds before checking again')
  last = now
  const response = await fetchImpl('https://lokox.devh.in/api/v1/station/live',{
    method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify({station:code,hrs:hours}),
    signal:AbortSignal.timeout(12000), credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'
  })
  if (!response.ok) throw new Error('Station feed unavailable (HTTP '+response.status+')')
  const result = {at:now,events:stationEvents(await response.json(),code)}
  cache.set(key,result)
  if (cache.size>30) cache.delete(cache.keys().next().value)
  return result
}

// Station responses use "19:57, 18 Dec". Anchor the year to the dated
// scheduled event, including trains that cross New Year at midnight.
export function stationTime(text, tt) {
  const match = /^(\d\d?):(\d\d), (\d\d?) ([A-Z][a-z]{2})$/.exec(text)
  if (!match || +match[1]>23 || +match[2]>59) return
  const month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(match[4])
  if (month<0) return
  const yr = new Date(tt).getUTCFullYear()
  for (const year of [yr,yr-1,yr+1]) {
    const local = Date.UTC(year,month,+match[3],+match[1],+match[2])
    if (new Date(local).getUTCDate()!==+match[3]) continue
    const at = local-19800000
    if (Math.abs(at-tt)<86400000) return at
  }
}
export function stationEvents(raw,code) {
  const d=raw?.data ?? raw
  if (d?.station?.code!==code || !Array.isArray(d.trains)) throw new Error('Station response could not be verified')
  const events=new Map()
  for(const t of d.trains) {
    const r=t?.live_data
    if (!r || r.train_no!==t.number || !/^\d{5}$/.test(t.number)) continue
    const stamp=Date.parse(r.last_update_isodate)
    const match=/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(r.startDate)
    if (!Number.isFinite(stamp) || !match) continue
    const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(match[2])
    if (month<0) continue
    const start=Date.UTC(+match[3],month,+match[1])/86400000
    if(new Date(start*86400000).getUTCDate()!==+match[1]) continue
    if (r.arrived===true && r.departed===true && stationTime(r.actDep,stamp)<stationTime(r.actArr,stamp)) continue
    for(const arr of [true,false]) {
      const tt=Date.parse(arr?r.scheduled_arrival:r.scheduled_departure)
      if (!Number.isFinite(tt)) continue
      const key=[t.number,start,arr?'arr':'dep',tt].join('/')
      const at=stationTime(arr?r.actArr:r.actDep,tt)
      const done=arr?r.arrived:r.departed
      const state=r.cancelled===true?'Cancelled':r.diverted===true?'Diverted':''
      events.set(key,events.has(key)?null:{stamp,state,at,done,platform:r.platform,rake:typeof t.rake==="string" ? t.rake.trim().slice(0,300) : ""})
    }
  }
  return events
}

export function boardReading(e,code,events,report,now) {
  const tt=e.abs*1000-19800000
  let item=events?.get([e.number,e.origin,e.type,tt].join('/'))
  if(report && report.number===e.number && report.date===isoDate(e.origin) &&
      (!item || report.stamp>item.stamp)) {
    const rows=report.rows.filter(r=>r.code===code)
    const r=rows[0], arr=e.type==='arr' || (e.type==='pass' && r?.schArr===tt)
    if(rows.length===1 && (e.type==='pass')===!r.stops && (arr?r.schArr:r.schDep)===tt) {
      item={stamp:report.stamp,at:arr?r.arr:r.dep,done:arr?r.arrObserved:r.depObserved,
        platform:r.platform,state:report.cancelled?'Cancelled':report.diverted?'Diverted':''}
    }
  }
  if(!item || !Number.isFinite(item.stamp) || item.stamp>now+120000) return {}
  const {stamp,state,at,done,platform}=item
  if(now-stamp>1800000) return {state:'Stale',stamp}
  if(state) return {state,stamp}
  const actual=done===true && at<=stamp && at<=now ? at : undefined
  const expected=done===false && at>stamp && at>now ? at : undefined
  return {stamp,platform,actual,expected,delta:actual==null?undefined:Math.round((actual-tt)/60000)}
}

export async function delayHistory(number, fetchImpl=fetch, now=Date.now()) {
  if (!/^\d{5}$/.test(number)) throw new Error('Invalid train number')
  const key='history/'+number
  const hit=cache.get(key)
  if(hit && now-hit.at<86400000) return hit
  if(now-last<SPACING_MS) throw new Error('Wait a few seconds before checking again')
  last=now
  const res=await fetchImpl('https://lokox.devh.in/api/v1/train/'+number+'/delays?duration=1m',{
    signal:AbortSignal.timeout(12000), credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'
  })
  if(!res.ok) throw new Error('History unavailable (HTTP '+res.status+')')
  const result={at:now,series:historySeries(await res.json(),number,now)}
  cache.set(key,result)
  if(cache.size>30) cache.delete(cache.keys().next().value)
  return result
}

export function historySeries(raw,number,now=Date.now()) {
  const d=raw?.data??raw
  if (d?.train_info?.train_number!==number || !d.history_by_station) throw new Error('Unverified train history')
  const result=new Map(), today=new Date(now+19800000).toISOString().slice(0,10)
  for(const [code,list] of Object.entries(d.history_by_station)) {
    if (!Array.isArray(list) || !/^[A-Z0-9]{2,6}$/.test(code)) continue
    const values=new Map()
    for(const row of list) {
      const date=row?.date, v=row?.delay_min
      if(!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0,10)!==date || date>today ||
          !Number.isFinite(v) || v<0 || v>1440) continue
      values.set(date,values.has(date)?null:v)
    }
    const samples=[...values].filter(([,v])=>v!==null).sort(([a],[b])=>a.localeCompare(b))
    if(samples.length) result.set(code,samples)
  }
  if(!result.size) throw new Error('No dated delay samples')
  return result
}
