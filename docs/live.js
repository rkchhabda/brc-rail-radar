// User-initiated live train reports via Loko (https://loko.devh.in/docs).
// Loko terms: call only when a person acts; no polling, scraping or server-side automation;
// at most 4 requests/second. This module therefore has no timers. Each request comes from
// one click, is cached for 60 s and spaced at least 3 s from the previous one.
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
