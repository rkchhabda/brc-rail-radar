// Live position and delay of every train in the division from Loko.
// One "Refresh live" press reads the national live map (one request: every running train with current and
// next station, delay and speed), then the station feed of each station below, a few seconds apart, for
// actual arrival/departure times and platforms there.
// Loko asks that the API is called only when a person acts, so there is no timer here.
import { PROVIDER, isoDate, stationTime } from './live.js?v=super1'

export const LIVE_STATIONS = ['ST', 'BH', 'BRC', 'ANND', 'ND', 'GDA', 'ADI']   // ADI: trains due from the Ahmedabad side
export const STATION_ENDPOINT = 'https://lokox.devh.in/api/v1/station/live'
export const MAP_ENDPOINT = 'https://lokox.devh.in/api/v1/live/map'
const MAP_MAX_AGE_MS = 30 * 60_000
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

// The live map: [number, ?, ?, lat, lon, bearing, delay min, ?, ?, current stn, km, next stn, km, speed km/h],
// with meta.observedAtMs[i] the time of each train's reading. Keeps trains for which keep(current, next) is true.
export function parseMapFeed(raw, keep = () => true, now = Date.now()) {
  const rows = raw?.data, seen = raw?.meta?.observedAtMs
  if (raw?.success === false || !Array.isArray(rows)) throw new Error('Live map response could not be verified')
  const fallback = Date.parse(raw?.meta?.timestamp)
  const out = new Map()
  rows.forEach((t, i) => {
    if (!Array.isArray(t) || !/^\d{5}$/.test(t[0] || '')) return
    const cur = /^[A-Z0-9]{1,6}$/.test(t[9] || '') ? t[9] : null, next = /^[A-Z0-9]{1,6}$/.test(t[11] || '') ? t[11] : null
    const delay = Number.isFinite(t[6]) ? Math.round(t[6]) : null
    const stamp = Number.isFinite(seen?.[i]) ? seen[i] : fallback
    if (!cur || delay == null || !Number.isFinite(stamp) || stamp > now + 120_000 || now - stamp > MAP_MAX_AGE_MS || !keep(cur, next)) return
    const rec = { number: t[0], cur, next, delay, stamp, speed: Number.isFinite(t[13]) ? Math.round(t[13]) : null,
      lat: Number.isFinite(t[3]) ? t[3] : null, lon: Number.isFinite(t[4]) ? t[4] : null }
    const had = out.get(t[0])
    if (!had || rec.stamp > had.stamp) out.set(t[0], rec)
  })
  return out
}

export class StationFeeds {
  constructor() { this.byTrain = new Map(); this.stations = new Map(); this.map = new Map(); this.mapAt = 0 }
  addMap(records, at = Date.now()) { this.map = records; this.mapAt = at }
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
    for (const [k, m] of this.map) if (now - m.stamp > MAP_MAX_AGE_MS) this.map.delete(k)
  }
  records(code) { const out = []; for (const e of this.byTrain.values()) if (e.at[code]) out.push(e.at[code]); return out }
  get size() { return new Set([...this.map.keys(), ...[...this.byTrain.values()].map(e => e.number)]).size }

  // A report in the same shape as a live train report (live.js readLive), so the views can use either.
  report(number, start, now = Date.now()) {
    const e = this.byTrain.get(number + '|' + start)
    const m = this.map.get(number)
    const mapRunning = m && now - m.stamp <= MAP_MAX_AGE_MS ? { code: m.cur, event: 'running', at: m.stamp, delay: m.delay, next: m.next, speed: m.speed } : null
    if (!e) return mapRunning ? { number, date: isoDate(start), provider: PROVIDER, source: 'live map', stamp: m.stamp, current: m.cur,
      cancelled: false, diverted: false, eta: false, latest: mapRunning, rows: [], delay: m.delay, next: m.next, speed: m.speed } : null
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
    let latest = lastActual && (!running || lastActual.code === running.code || lastActual.at >= fresh.stamp - 60_000) ? lastActual : running || lastActual || null
    let stamp = fresh.stamp, current = fresh.cur, runDelay = delay, source = 'station feed'
    if (mapRunning && m.stamp > fresh.stamp && (!lastActual || lastActual.at < m.stamp - 60_000)) {
      latest = mapRunning; stamp = m.stamp; current = m.cur; runDelay = m.delay; source = 'live map + station feed'
    }
    return { number, date: isoDate(start), provider: PROVIDER, source, stamp, current,
      cancelled: fresh.cancelled, diverted: fresh.diverted, eta: false, latest, rows, delay: runDelay, next: m?.next ?? null, speed: m?.speed ?? null }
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

export async function fetchMapFeed(keep, fetchImpl = fetch, now = Date.now()) {
  const res = await fetchImpl(MAP_ENDPOINT, { signal: AbortSignal.timeout(20_000), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  if (res.status === 429) throw Object.assign(new Error('Live service is busy (rate limited)'), { busy: true })
  if (!res.ok) throw new Error('Live map unavailable (HTTP ' + res.status + ')')
  return parseMapFeed(await res.json(), keep, now)
}

export const REFRESH_STEPS = 1 + LIVE_STATIONS.length

// One refresh: the live map, then every station once, spaced. Stops early if the service says it is busy.
export async function refreshAll(feeds, { keep, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), onProgress = () => {} } = {}) {
  const problems = []
  let done = 0, mapTrains = null
  try { const m = await fetchMapFeed(keep, fetchImpl, now()); feeds.addMap(m, now()); mapTrains = m.size }
  catch (err) { problems.push(err.message); if (err.busy) { feeds.prune(now()); return { done, mapTrains, problems } } }
  onProgress(1, REFRESH_STEPS)
  for (const [i, code] of LIVE_STATIONS.entries()) {
    await sleep(SPACING_MS)
    try { feeds.add(code, await fetchStationFeed(code, fetchImpl, now()), now()); done++ }
    catch (err) { problems.push(err.message); if (err.busy) break }
    onProgress(i + 2, REFRESH_STEPS)
  }
  feeds.prune(now())
  return { done, mapTrains, problems }
}

// Trains due at an interchange station (ST, ADI, GDA) from the next division, from station-feed records.
// A train still on its way shows its expected arrival (Loko's forecast, else timetable + delay); one
// already at the station shows when it arrived; a train that has left is no longer "expected".
// `origin` counts trains starting at the station (they come from the neighbouring division too).
export function interchangeRows(records, { now = Date.now(), hours = 3, origin = true, keep = () => true } = {}) {
  const rows = []
  for (const s of records) {
    if (!keep(s.number) || s.departed || s.cancelled) continue
    const starts = s.schArr == null
    if (starts && !origin) continue
    const tt = starts ? s.schDep : s.schArr
    if (tt == null) continue
    const delay = starts ? s.delayDep : s.delayArr
    let at = null, state = 'expected'
    if (!starts && s.arrived) { at = s.actArr; state = 'arrived' }
    else {
      const forecast = starts ? s.actDep : s.actArr
      at = forecast != null && forecast > s.stamp - 60_000 ? forecast : Number.isFinite(delay) ? tt + delay * 60_000 : null
      if (at == null) continue
      if (at < now - 15 * 60_000 || at > now + hours * 3600_000) continue
    }
    rows.push({ number: s.number, station: s.station, kind: starts ? 'dep' : 'arr', tt, at, state,
      delay: Number.isFinite(delay) ? delay : Math.round((at - tt) / 60_000), platform: s.platform, cur: s.cur, stamp: s.stamp, source: 'Loko' })
  }
  return rows.sort((a, b) => a.at - b.at)
}
