// Same-day and shift reports from the backend's day log (GET /api/events?date=…): every arrival and
// departure seen on the NTES boards of BRC, ANND, BH, GDA, PRTN, EKNR, ST and ADI. Converted to the
// daily-records shape (yesterday.js) so the punctuality report is computed the same way. Coverage is
// those eight stations only, so it is coarser than the public daily records, which replace it when
// they arrive (two days later).
import { MONITORING_GROUPS } from './network-config.js?v=lines1'

export const DIVISION_CODES = new Set(MONITORING_GROUPS.flatMap(g => g.stations))
const IST_MS = 19_800_000

// Minutes from 00:00 IST of `date` (may be below 0 or above 1440 for a neighbouring day).
const minutesFrom = (iso, dayStart) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? Math.round((t - dayStart) / 60_000) : null }

export function eventsToReport(payload, { trains = {}, now = Date.now(), inside = DIVISION_CODES } = {}) {
  const date = payload?.date
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Array.isArray(payload?.events)) throw new Error('Day log could not be read')
  const dayStart = Date.parse(date + 'T00:00:00Z') - IST_MS
  const byTrain = new Map()
  for (const e of payload.events) {
    if (!/^\d{5}$/.test(e?.trainNumber || '') || !e.station || e.status === 'Cancelled') continue
    const schArr = minutesFrom(e.scheduledArrival, dayStart), schDep = minutesFrom(e.scheduledDeparture, dayStart)
    if (schArr == null && schDep == null) continue
    const actArr = minutesFrom(e.actualArrival, dayStart), actDep = e.status === 'Departed' ? minutesFrom(e.actualDeparture, dayStart) : null
    const stop = [e.station, inside.has(e.station) ? 1 : 0, schArr, schDep, actArr, actDep,
      actArr != null && schArr != null ? actArr - schArr : null, actDep != null && schDep != null ? actDep - schDep : null]
    const run = byTrain.get(e.trainNumber) || byTrain.set(e.trainNumber, { name: e.trainName, stops: [] }).get(e.trainNumber)
    run.stops.push(stop)
  }
  const runs = []
  for (const [n, r] of byTrain) {
    const stops = r.stops.sort((a, b) => (a[2] ?? a[3]) - (b[2] ?? b[3]))
    if (!stops.some(s => s[1])) continue
    const last = stops.at(-1)
    runs.push({ n, start: date, name: trains[n]?.name || r.name, cat: trains[n]?.cat || '',
      status: last[3] == null || last[5] != null ? 'completed' : 'running', stops })
  }
  runs.sort((a, b) => a.n.localeCompare(b.n))
  const today = new Date(now + IST_MS).toISOString().slice(0, 10)
  return { meta: { format: 'brc-rail-radar-actuals/1', date, provisional: true, live: true, partial: date >= today,
    source: 'NTES station boards via brc-rail-radar-backend', licence: 'NTES (Indian Railways), unofficial',
    attribution: 'NTES boards of ' + (payload.stations || []).join(', '), files: ['day log'], built_at: new Date(now).toISOString(),
    runs: runs.length, excluded_categories: [] }, runs }
}
