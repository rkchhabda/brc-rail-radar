// Live NTES delays for the public site, from our own backend (github.com/rkchhabda/brc-rail-radar-backend).
// The backend reads the NTES boards of eight stations every 2 minutes. This is not Loko: the rule against
// automatic calls in live.js applies to Loko only.
// An "Expected" train has a delay but no reported position, so it is never shown as being at that station.
import { DAY, IST_OFFSET, istParts, legState } from './sim.js?v=super1'
import { isoDate } from './live.js?v=super1'

export const LIVE_API_BASE_URL = 'https://brc-rail-radar.duckdns.org'
export const POLL_MS = 30_000          // retry interval when the backend is late or down
export const BACKEND_CYCLE_MS = 120_000 // the backend reads the NTES boards every 2 min
export const TIMEOUT_MS = 25_000       // the backend may take 20 s to answer just after it starts
// A train that left the boards keeps its last report and delay until its (delayed) timetable takes it out
// of the Division; this is only an upper bound, so that a run never seen again is finally dropped.
export const FORGET_MS = 12 * 60 * 60_000
const HOLD_MS = 10 * 60_000            // trust "arrived, not departed" this long
const OVERDUE_MS = 30 * 60_000
const MIN = 60_000, DAY_MS = DAY * 1000

// ?api=http://localhost:8000 reads a local backend; ?api=off uses the timetable only. Other addresses are
// ignored, so that a shared link cannot make the public site show somebody else's data.
export function apiBase(search, fallback = LIVE_API_BASE_URL) {
  const asked = new URLSearchParams(search).get('api')
  if (!asked) return fallback
  if (asked === 'off') return null
  try {
    const url = new URL(asked)
    if (/^https?:$/.test(url.protocol) && ['localhost', '127.0.0.1'].includes(url.hostname)) return url.origin
  } catch { /* not an address */ }
  return fallback
}

const clock = text => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text ?? '')
  return m ? +m[1] * 60 + +m[2] : null
}
// The moment an HH:MM (IST) falls nearest to another moment.
export function nearest(minutes, around) {
  const { day } = istParts(around)
  const at = (day * DAY + minutes * 60 - IST_OFFSET) * 1000
  return at + Math.round((around - at) / DAY_MS) * DAY_MS
}

// One API train → one dated run, or null when it cannot be matched to the timetable.
export function readTrain(t, trains, now = Date.now()) {
  const number = t?.trainNumber, code = t?.lastStation, status = t?.status
  const stamp = Date.parse(t?.updatedAt)
  const offset = trains[number]?.tr_days?.[code]
  if (!/^\d{5}$/.test(number ?? '') || offset == null || !Number.isFinite(stamp) || stamp > now + 2 * MIN) return null
  if (!['Expected', 'Arrived', 'Departed', 'Cancelled'].includes(status)) return null
  const delay = Number.isInteger(t.delayMinutes) && t.delayMinutes >= 0 ? t.delayMinutes : null
  const arr = clock(t.scheduledArrival), dep = clock(t.scheduledDeparture)
  if (arr == null && dep == null) return null
  // The API gives clock times only. NTES lists trains around now, so scheduled + delay is near the stamp.
  const late = (delay ?? 0) * MIN
  const first = nearest(arr ?? dep, stamp - late)
  const schArr = arr == null ? null : first
  const schDep = dep == null ? null : arr == null ? first : first + ((dep - arr + 1440) % 1440) * MIN
  const actual = (text, sch) => { const m = clock(text); return m == null || sch == null ? null : nearest(m, sch + late) }
  const actArr = actual(t.actualArrival, schArr), actDep = actual(t.actualDeparture, schDep)
  const expArr = actual(t.expectedArrival, schArr), expDep = actual(t.expectedDeparture, schDep)
  const departed = status === 'Departed' && actDep != null, arrived = (departed || status === 'Arrived') && actArr != null
  if (status !== 'Cancelled' && !departed && !arrived) {
    // Not there yet: usable only with a delay, and only while the expected time is still plausible.
    if (status !== 'Expected' || delay == null || first + late < stamp - OVERDUE_MS) return null
  }
  return { number, code, status, stamp, schArr, schDep, actArr, actDep, expArr, expDep, arrived, departed,
    start: istParts(schDep ?? schArr).day - offset,
    delay: departed ? Math.round((actDep - schDep) / MIN) : delay ?? (arrived ? Math.round((actArr - schArr) / MIN) : null),
    platform: /^[0-9A-Z]{1,3}$/i.test(t.platform ?? '') ? t.platform : null }
}

// One day-log event (GET /api/events) → an observed station visit, or null. The log keeps full
// IST date-times, so the run's origin day follows from the timetable day offset of that station.
// A station a train only passes has no day number of its own: take its neighbour's (GER: the backend
// logs trains passing GER from NTES running status). A run crossing midnight just there is not matched.
const NEAR = { GER: ['ND', 'ADI', 'VTA', 'MAN', 'MHD', 'ANND', 'BRC'] }
function dayOffset(days, code) {
  if (days?.[code] != null) return days[code]
  const near = (NEAR[code] || []).find(c => days?.[c] != null)
  return near ? days[near] : undefined
}

export function readLogEvent(e, trains) {
  const number = e?.trainNumber, code = e?.station, offset = dayOffset(trains[number]?.tr_days, code)
  if (!/^\d{5}$/.test(number ?? '') || !code || offset == null || e.status === 'Cancelled') return null
  const t = v => { const ms = Date.parse(v ?? ''); return Number.isFinite(ms) ? ms : null }
  const schArr = t(e.scheduledArrival), schDep = t(e.scheduledDeparture)
  const actArr = t(e.actualArrival), actDep = e.status === 'Departed' ? t(e.actualDeparture) : null
  if ((schArr == null && schDep == null) || (actArr == null && actDep == null)) return null
  const stamp = t(e.seenAt) ?? actDep ?? actArr
  const platform = /^[0-9A-Z]{1,3}$/i.test(e.platform ?? '') ? e.platform : null
  return { number, code, start: istParts(schDep ?? schArr).day - offset, schArr, schDep, actArr, actDep, stamp, platform }
}

export class NtesLive {
  constructor() { this.runs = new Map(); this.log = new Map(); this.sync = 0; this.stale = false; this.matched = 0; this.error = null }

  // Arrivals and departures already seen today on the eight boards, so that a train's report keeps the
  // stations it has passed (the live list only holds its latest board).
  addLog(payload, trains) {
    if (!payload || !Array.isArray(payload.events)) throw new Error('Day log could not be read')
    const next = new Map()
    for (const e of payload.events) {
      const v = readLogEvent(e, trains)
      if (v) (next.get(v.number) || next.set(v.number, []).get(v.number)).push(v)
    }
    this.log = next
  }

  // Observed visits of one dated run: the day log, plus the live list's own arrival/departure.
  seen(number, day) {
    const out = new Map()
    for (const v of this.log.get(number) || []) if (v.start === day) out.set(v.code, v)
    const r = this.runs.get(number)
    if (r && r.start === day && (r.arrived || r.departed)) {
      const old = out.get(r.code)
      out.set(r.code, { number, code: r.code, start: day, schArr: r.schArr ?? old?.schArr ?? null, schDep: r.schDep ?? old?.schDep ?? null,
        actArr: r.arrived ? r.actArr : old?.actArr ?? null, actDep: r.departed ? r.actDep : old?.actDep ?? null })
    }
    return [...out.values()].sort((a, b) => (a.actDep ?? a.actArr) - (b.actDep ?? b.actArr))
  }

  // Latest observed run built from the day log when a train has left /api/trains (e.g. after refresh).
  latestFromLog(number, day = null, now = Date.now()) {
    const visits = (this.log.get(number) || [])
      .filter(v => (day == null || v.start === day) && (v.actDep != null || v.actArr != null))
      .sort((a, b) => (a.actDep ?? a.actArr) - (b.actDep ?? b.actArr))
    const v = visits.at(-1)
    if (!v) return null
    const stamp = v.stamp ?? v.actDep ?? v.actArr
    if (day == null && now - stamp >= FORGET_MS) return null
    const departed = v.actDep != null, arrived = v.actArr != null
    const delay = departed && v.schDep != null ? Math.round((v.actDep - v.schDep) / MIN)
      : arrived && v.schArr != null ? Math.round((v.actArr - v.schArr) / MIN) : null
    return { number, code: v.code, status: departed ? 'Departed' : 'Arrived', stamp,
      schArr: v.schArr, schDep: v.schDep, actArr: v.actArr, actDep: v.actDep,
      expArr: null, expDep: null, arrived, departed, start: v.start, delay, platform: v.platform ?? null }
  }

  add(raw, trains, now = Date.now()) {
    if (!raw || !Array.isArray(raw.trains)) throw new Error('Live data could not be read')
    const next = new Map()
    for (const t of raw.trains) {
      const r = readTrain(t, trains, now)
      if (!r) continue
      const prev = this.runs.get(r.number)
      // Preserve last known stamp, actual times, and expected times if the new update omits them.
      if (prev && prev.start === r.start && prev.code === r.code) {
        const merged = {
          ...r,
          stamp: Number.isFinite(r.stamp) ? r.stamp : prev.stamp,
          actArr: r.actArr ?? prev.actArr,
          actDep: r.actDep ?? prev.actDep,
          expArr: r.expArr ?? prev.expArr,
          expDep: r.expDep ?? prev.expDep,
          arrived: r.arrived || prev.arrived,
          departed: r.departed || prev.departed,
          platform: r.platform ?? prev.platform,
        }
        next.set(r.number, merged)
      } else {
        next.set(r.number, r)
      }
    }
    this.matched = next.size
    this.sync = Date.parse(raw.lastSuccessfulSync) || 0
    this.stale = raw.stale === true
    // A train past its last polled station drops off the boards. Keep its last delay, actuals & expected times.
    for (const [n, r] of this.runs) if (!next.has(n) && now - r.stamp < FORGET_MS) next.set(n, r)
    this.runs = next
    this.error = null
  }

  // The run to move by its delay, or null to keep the timetable.
  // Falls back to the day log (/api/events) when a departed train is missing from /api/trains.
  shift(number, now = Date.now()) {
    const r = this.runs.get(number)
    if (r && r.delay != null && r.status !== 'Cancelled' && now - r.stamp < FORGET_MS) return r
    if (r) return null
    const logged = this.latestFromLog(number, null, now)
    return logged && logged.delay != null ? logged : null
  }

  // Same shape as a live train report (live.js readLive). Forecasts are never marked as observed.
  report(number, day) {
    let r = this.runs.get(number)
    if (!r || r.start !== day) r = this.latestFromLog(number, day)
    if (!r || r.start !== day) return null
    const ahead = sch => sch == null || r.delay == null ? undefined : sch + r.delay * MIN
    const row = { code: r.code, stops: true, schArr: r.schArr ?? undefined, schDep: r.schDep ?? undefined,
      arr: r.arrived ? r.actArr : (r.expArr ?? ahead(r.schArr)), dep: r.departed ? r.actDep : (r.expDep ?? ahead(r.schDep)),
      arrObserved: r.arrived, depObserved: r.departed,
      delayArr: r.arrived ? Math.round((r.actArr - r.schArr) / MIN) : undefined, delayDep: r.departed ? r.delay : undefined,
      platform: r.platform ?? undefined }
    const expDelay = r.expArr != null && r.schArr != null ? Math.round((r.expArr - r.schArr) / MIN)
      : r.expDep != null && r.schDep != null ? Math.round((r.expDep - r.schDep) / MIN) : r.delay
    const latest = r.status === 'Cancelled' ? null : r.departed ? { code: r.code, event: 'departed', at: r.actDep, delay: r.delay }
      : r.arrived ? { code: r.code, event: 'arrived', at: r.actArr, delay: r.delay }
      : { code: r.code, event: 'expected', at: r.stamp, delay: expDelay }
    // Stations already passed, from the day log (actual times only; the current board's row comes last).
    const passed = this.seen(number, day).filter(v => v.code !== r.code).map(v => ({ code: v.code, stops: true,
      schArr: v.schArr ?? undefined, schDep: v.schDep ?? undefined, arr: v.actArr ?? undefined, dep: v.actDep ?? undefined,
      arrObserved: v.actArr != null, depObserved: v.actDep != null,
      delayArr: v.actArr != null && v.schArr != null ? Math.round((v.actArr - v.schArr) / MIN) : undefined,
      delayDep: v.actDep != null && v.schDep != null ? Math.round((v.actDep - v.schDep) / MIN) : undefined }))
    return { number, date: isoDate(day), provider: 'ntes', source: 'NTES', stamp: r.stamp, current: null,
      cancelled: r.status === 'Cancelled', diverted: false, eta: false, latest, rows: [...passed, row], delay: r.delay, next: null }
  }

  fresh(now = Date.now()) { return this.sync > 0 && now - this.sync < 30 * MIN }
}

// State of a leg with the run's delay applied: where the timetable had the train `delay` minutes ago.
export function delayedState(leg, ms, run, now = ms) {
  const { day, tod } = istParts(ms)
  if (!run) return legState(leg, day, tod)
  const then = istParts(ms - run.delay * MIN)
  const s = legState(leg, then.day, then.tod)
  if (s?.originDay === run.start) {
    if (run.arrived && !run.departed && leg[1] === run.code && now - run.stamp < HOLD_MS) return { ...s, f: 0, halted: true, delay: run.delay }
    return { ...s, delay: run.delay }
  }
  const other = legState(leg, day, tod)   // another day's run of the same number
  return other && other.originDay !== run.start ? other : null
}

// sim.js activeRuns, with delays. The run NTES reports wins over another day's run of the same number.
export function delayedRuns(legs, ms, shift) {
  const out = new Map(), cache = new Map()
  const rank = r => [r.delay == null ? 0 : 1, -r.leg[7], r.leg[3]]
  for (const leg of legs) {
    const n = leg[0]
    if (!cache.has(n)) cache.set(n, shift(n))
    const s = delayedState(leg, ms, cache.get(n))
    if (!s) continue
    const next = { leg, ...s }, prior = out.get(n)
    if (prior) {
      const a = rank(next), b = rank(prior), i = a.findIndex((v, k) => v !== b[k])
      if (i < 0 || a[i] < b[i]) continue
    }
    out.set(n, next)
  }
  return out
}

export async function fetchDayLog(base, fetchImpl = fetch) {
  const res = await fetchImpl(base + '/api/events', { signal: AbortSignal.timeout(TIMEOUT_MS),
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error('Day log unavailable (HTTP ' + res.status + ')')
  return res.json()
}

export async function fetchTrains(base, fetchImpl = fetch) {
  const res = await fetchImpl(base + '/api/trains', { signal: AbortSignal.timeout(TIMEOUT_MS),
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error('Live data unavailable (HTTP ' + res.status + ')')
  return res.json()
}
