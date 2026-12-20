// Live NTES delays for the public site, from our own backend (github.com/rkchhabda/brc-rail-radar-backend).
// The backend reads the NTES boards of six stations every 3 minutes. This is not Loko: the rule against
// automatic calls in live.js applies to Loko only.
// An "Expected" train has a delay but no reported position, so it is never shown as being at that station.
import { DAY, IST_OFFSET, istParts, legState } from './sim.js?v=super1'
import { isoDate } from './live.js?v=super1'

export const LIVE_API_BASE_URL = 'https://brc-rail-radar.duckdns.org'
export const POLL_MS = 30_000          // retry interval when the backend is late or down
export const BACKEND_CYCLE_MS = 120_000 // the backend reads the NTES boards every 2 min
export const TIMEOUT_MS = 25_000       // the backend may take 20 s to answer just after it starts
const FORGET_MS = 90 * 60_000          // a train that left the boards keeps its last delay this long
const HOLD_MS = 10 * 60_000            // trust "arrived, not departed" this long
const OVERDUE_MS = 10 * 60_000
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
  const departed = status === 'Departed' && actDep != null, arrived = (departed || status === 'Arrived') && actArr != null
  if (status !== 'Cancelled' && !departed && !arrived) {
    // Not there yet: usable only with a delay, and only while the expected time is still plausible.
    if (status !== 'Expected' || delay == null || first + late < stamp - OVERDUE_MS) return null
  }
  return { number, code, status, stamp, schArr, schDep, actArr, actDep, arrived, departed,
    start: istParts(schDep ?? schArr).day - offset,
    delay: departed ? Math.round((actDep - schDep) / MIN) : delay ?? (arrived ? Math.round((actArr - schArr) / MIN) : null),
    platform: /^[0-9A-Z]{1,3}$/i.test(t.platform ?? '') ? t.platform : null }
}

export class NtesLive {
  constructor() { this.runs = new Map(); this.sync = 0; this.stale = false; this.matched = 0; this.error = null }

  add(raw, trains, now = Date.now()) {
    if (!raw || !Array.isArray(raw.trains)) throw new Error('Live data could not be read')
    const next = new Map()
    for (const t of raw.trains) { const r = readTrain(t, trains, now); if (r) next.set(r.number, r) }
    this.matched = next.size
    this.sync = Date.parse(raw.lastSuccessfulSync) || 0
    this.stale = raw.stale === true
    // A train past its last polled station drops off the boards. Keep its last delay for a while.
    for (const [n, r] of this.runs) if (!next.has(n) && now - r.stamp < FORGET_MS) next.set(n, r)
    this.runs = next
    this.error = null
  }

  // The run to move by its delay, or null to keep the timetable.
  shift(number, now = Date.now()) {
    const r = this.runs.get(number)
    return r && r.delay != null && r.status !== 'Cancelled' && now - r.stamp < FORGET_MS ? r : null
  }

  // Same shape as a live train report (live.js readLive). Forecasts are never marked as observed.
  report(number, day) {
    const r = this.runs.get(number)
    if (!r || r.start !== day) return null
    const ahead = sch => sch == null || r.delay == null ? undefined : sch + r.delay * MIN
    const row = { code: r.code, stops: true, schArr: r.schArr ?? undefined, schDep: r.schDep ?? undefined,
      arr: r.arrived ? r.actArr : ahead(r.schArr), dep: r.departed ? r.actDep : ahead(r.schDep),
      arrObserved: r.arrived, depObserved: r.departed,
      delayArr: r.arrived ? Math.round((r.actArr - r.schArr) / MIN) : undefined, delayDep: r.departed ? r.delay : undefined,
      platform: r.platform ?? undefined }
    const latest = r.status === 'Cancelled' ? null : r.departed ? { code: r.code, event: 'departed', at: r.actDep, delay: r.delay }
      : r.arrived ? { code: r.code, event: 'arrived', at: r.actArr, delay: r.delay }
      : { code: r.code, event: 'expected', at: r.stamp, delay: r.delay }
    return { number, date: isoDate(day), provider: 'ntes', source: 'NTES', stamp: r.stamp, current: null,
      cancelled: r.status === 'Cancelled', diverted: false, eta: false, latest, rows: [row], delay: r.delay, next: null }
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

export async function fetchTrains(base, fetchImpl = fetch) {
  const res = await fetchImpl(base + '/api/trains', { signal: AbortSignal.timeout(TIMEOUT_MS),
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error('Live data unavailable (HTTP ' + res.status + ')')
  return res.json()
}
