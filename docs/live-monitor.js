// Live position and delay of every train in the division from Loko station feeds.
// One "Refresh live" press reads the station feed of each station below, a few seconds apart:
// each feed lists the trains due there in the next hours with current location, delay and platform.
// Loko asks that the API is called only when a person acts, so there is no timer here.
import { PROVIDER, isoDate, stationTime } from './live.js?v=super1'

export const LIVE_STATIONS = ['ST', 'BH', 'BRC', 'ANND', 'ND', 'GDA']
export const STATION_ENDPOINT = 'https://lokox.devh.in/api/v1/station/live'
export const FEED_HOURS = 3
export const SPACING_MS = 3_500        // between the station requests of one refresh
export const MIN_INTERVAL_MS = 60_000  // Loko caches live data for about a minute
const KEEP_MS = 6 * 3600_000

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
// "00:18" → 18, "-00:05" → -5, "RIGHT TIME" → 0.
export function delayMinutes(text) {
  if (typeof text !== 'string') return null
  const t = text.trim().toUpperCase()
  if (t === 'RIGHT TIME' || t === 'ON TIME') return 0
  const m = /^(-)?(\d{1,2}):(\d\d)$/.exec(t)
  return m ? (m[1] ? -1 : 1) * (+m[2] * 60 + +m[3]) : null
}
const startDay = text => {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(text || '')
  const mon = m ? MONTHS.indexOf(m[2]) : -1
  if (mon < 0) return null
  const ms = Date.UTC(+m[3], mon, +m[1])
  return new Date(ms).getUTCDate() === +m[1] ? ms / 86400_000 : null
}
const iso = s => { const t = Date.parse(s); return Number.isFinite(t) ? t : null }

// One station feed → one record per train run with a live update.
export function parseStationFeed(raw, code, now = Date.now()) {
  const d = raw?.data ?? raw
  if (d?.station?.code !== code || !Array.isArray(d.trains)) throw new Error('Station response could not be verified')
  const out = []
  for (const t of d.trains) {
    const r = t?.live_data
    if (!r || !/^\d{5}$/.test(t.number || '') || r.train_no !== t.number) continue
    const stamp = iso(r.last_update_isodate), start = startDay(r.startDate)
    if (stamp == null || start == null || stamp > now + 120_000) continue
    const schArr = iso(r.scheduled_arrival), schDep = iso(r.scheduled_departure)
    const actArr = schArr != null ? stationTime(r.actArr, schArr) ?? null : null
    const actDep = schDep != null ? stationTime(r.actDep, schDep) ?? null : null
    out.push({ number: t.number, start, station: code, stamp, cur: /^[A-Z0-9]{1,6}$/.test(r.cur_stn || '') ? r.cur_stn : null,
      schArr, schDep, actArr, actDep,
      arrived: r.arrived === true && actArr != null && actArr <= stamp, departed: r.departed === true && actDep != null && actDep <= stamp,
      delayArr: delayMinutes(r.delay_in_arrival), delayDep: delayMinutes(r.delay_in_departure),
      platform: /^[0-9A-Z]{1,3}$/.test(String(r.platform || '')) ? String(r.platform) : null,
      cancelled: r.cancelled === true, diverted: r.diverted === true })
  }
  return out
}

export class StationFeeds {
  constructor() { this.byTrain = new Map(); this.stations = new Map() }
  add(code, records, at = Date.now()) {
    this.stations.set(code, { at, trains: records.length })
    for (const s of records) {
      const key = s.number + '|' + s.start
      const e = this.byTrain.get(key) || { number: s.number, start: s.start, at: {} }
      e.at[code] = s
      this.byTrain.set(key, e)
    }
  }
  prune(now = Date.now()) {
    for (const [k, e] of this.byTrain) if (Object.values(e.at).every(s => now - s.stamp > KEEP_MS)) this.byTrain.delete(k)
  }
  get size() { return this.byTrain.size }

  // A report in the same shape as a live train report (live.js readLive), so the views can use either.
  report(number, start, now = Date.now()) {
    const e = this.byTrain.get(number + '|' + start)
    if (!e) return null
    const recs = Object.values(e.at)
    const fresh = recs.reduce((a, b) => b.stamp > a.stamp ? b : a)
    const rows = recs.map(s => ({ code: s.station, stops: true, schArr: s.schArr ?? undefined, schDep: s.schDep ?? undefined,
      arr: s.arrived ? s.actArr : undefined, dep: s.departed ? s.actDep : undefined,
      arrObserved: s.arrived && s.actArr <= now, depObserved: s.departed && s.actDep <= now,
      delayArr: s.arrived ? s.delayArr : undefined, delayDep: s.departed ? s.delayDep : undefined, platform: s.platform }))
      .sort((a, b) => (a.schArr ?? a.schDep) - (b.schArr ?? b.schDep))
    const events = rows.flatMap(r => [r.arrObserved && { code: r.code, event: 'arrived', at: r.arr, delay: r.delayArr },
      r.depObserved && { code: r.code, event: 'departed', at: r.dep, delay: r.delayDep }].filter(Boolean))
    const lastActual = events.sort((a, b) => b.at - a.at)[0]
    const delay = fresh.departed ? fresh.delayDep : fresh.delayArr ?? fresh.delayDep
    const running = fresh.cur && Number.isFinite(delay) ? { code: fresh.cur, event: 'running', at: fresh.stamp, delay } : null
    const latest = lastActual && (!running || lastActual.code === running.code || lastActual.at >= fresh.stamp - 60_000) ? lastActual : running || lastActual || null
    return { number, date: isoDate(start), provider: PROVIDER, source: 'station feed', stamp: fresh.stamp, current: fresh.cur,
      cancelled: fresh.cancelled, diverted: fresh.diverted, eta: false, latest, rows, delay }
  }
}

export async function fetchStationFeed(code, fetchImpl = fetch, now = Date.now()) {
  if (!LIVE_STATIONS.includes(code)) throw new Error('Station not in the live list')
  const res = await fetchImpl(STATION_ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ station: code, hrs: FEED_HOURS }),
    signal: AbortSignal.timeout(12_000), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
  })
  if (res.status === 429) throw Object.assign(new Error('Live service is busy (rate limited)'), { busy: true })
  if (!res.ok) throw new Error(code + ': station feed unavailable (HTTP ' + res.status + ')')
  return parseStationFeed(await res.json(), code, now)
}

// One refresh: every station once, spaced. Stops early if the service says it is busy.
export async function refreshAll(feeds, { fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), onProgress = () => {} } = {}) {
  const problems = []
  let done = 0
  for (const [i, code] of LIVE_STATIONS.entries()) {
    if (i) await sleep(SPACING_MS)
    try { feeds.add(code, await fetchStationFeed(code, fetchImpl, now()), now()); done++ }
    catch (err) { problems.push(err.message); if (err.busy) break }
    onProgress(i + 1, LIVE_STATIONS.length)
  }
  feeds.prune(now())
  return { done, problems }
}
