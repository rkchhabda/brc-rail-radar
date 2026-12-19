// "Yesterday" section-wise running position from public daily records
// (pjay-in/indian-railways-delays, NTES-derived, CC BY 4.0). Pure functions; no DOM.
//
// A report (build_yesterday.py) lists runs with halts in the division on one IST date.
// Each stop: [code, inDivision, schArr, schDep, actArr, actDep, arrDelay, depDelay],
// times in minutes from 00:00 IST of the report date, delays in minutes (reported only).
//
// A train's band on a board is its delay at its last halt on that board. Its band for the
// division is its delay at its last halt in the division. 0 minutes late or less is right time.
import { MONITORING_GROUPS, routeInfo, singleDirection } from './network-config.js?v=lines1'

export const BANDS = ['right', 'late-10', 'late-30', 'late-31', 'no-report']

// Train category codes in the daily records, grouped as the app's colours.
const PREMIUM = new Set(['RAJ', 'SHT', 'JSH', 'VNDB', 'VNDS', 'TEJ'])
const LOCAL = new Set(['PAS', 'MEMU', 'DMU', 'EMU', 'VNDM'])
export function categoryGroup(code) {
  const c = String(code || '').toUpperCase()
  if (PREMIUM.has(c)) return 'premium'
  if (LOCAL.has(c)) return 'local'
  return c ? 'express' : 'unknown'
}

export function band(delay) {
  if (!Number.isFinite(delay)) return 'no-report'
  if (delay <= 0) return 'right'
  if (delay <= 10) return 'late-10'
  if (delay <= 30) return 'late-30'
  return 'late-31'
}

// Delay leaving a halt, or on arrival where there is no reported departure.
const stopDelay = s => Number.isFinite(s[7]) ? s[7] : Number.isFinite(s[6]) ? s[6] : null
const eventTime = s => Number.isFinite(s[3]) ? s[3] : s[2]
const onDate = s => Number.isFinite(eventTime(s)) && eventTime(s) >= 0 && eventTime(s) < 1440

// Direction from the route between the first and last halts. A train with a single
// halt in the division takes the train-number rule the app uses on single lines.
export function direction(number, stops) {
  const a = stops[0], b = stops.at(-1)
  return a && b && a[0] !== b[0] ? routeInfo([number, a[0], b[0]]).direction : singleDirection(number)
}

// One entry per train and board, plus one per train for the division.
export function entries(report, groups = MONITORING_GROUPS) {
  const out = []
  for (const run of report?.runs || []) {
    if (run.status === 'cancelled' || !Array.isArray(run.stops)) continue
    const inside = run.stops.filter(s => s[1])
    if (!inside.length) continue
    const group = categoryGroup(run.cat)
    const runDir = direction(run.n, inside)
    const make = (board, stops) => {
      const last = stops.at(-1), first = stops[0]
      if (!onDate(last)) return
      const exit = stopDelay(last), entry = stopDelay(first)
      const dir = first[0] !== last[0] ? direction(run.n, stops) : runDir
      out.push({
        board, n: run.n, start: run.start, name: run.name, cat: run.cat, group, direction: dir,
        band: band(exit), entry: first[0], entryDelay: entry, exit: last[0], exitDelay: exit,
        change: Number.isFinite(entry) && Number.isFinite(exit) && first !== last ? exit - entry : null,
        exitTime: eventTime(last)
      })
    }
    for (const g of groups) {
      const set = new Set(g.stations)
      const stops = inside.filter(s => set.has(s[0]))
      if (stops.length) make(g.id, stops)
    }
    make('division', inside)
  }
  return out
}

export function table(list, { direction = '', group = '', groups = MONITORING_GROUPS } = {}) {
  const keep = e => (!direction || e.direction === direction) && (!group || e.group === group)
  const count = board => {
    const rows = list.filter(e => e.board === board && keep(e))
    const c = Object.fromEntries(BANDS.map(b => [b, 0]))
    for (const e of rows) c[e.band]++
    return { total: rows.length, ...c }
  }
  return {
    boards: groups.map(g => ({ id: g.id, name: g.name, title: g.description, ...count(g.id) })),
    division: count('division')
  }
}

export function trainsIn(list, board, status, filters = {}) {
  const { direction = '', group = '' } = filters
  return list
    .filter(e => (board ? e.board === board : e.board === 'division') && (!status || e.band === status) &&
      (!direction || e.direction === direction) && (!group || e.group === group))
    .sort((a, b) => (b.exitDelay ?? -1e9) - (a.exitDelay ?? -1e9) || a.n.localeCompare(b.n))
}

// ---------------------------------------------------------------- division exit and right-time start
// Exit: where each train leaves the division through ST, GER or GDA, or the terminal where it ends
// inside. build_yesterday.py keeps one halt before and one after the division, so a first kept halt
// inside the division with no scheduled arrival is the origin, and a last kept halt inside with no
// scheduled departure is the terminal.
//
// distances (exit-distances.json, from TrainRadar / OpenStreetMap track):
//   inside[code][exit]  km along division track from a division station to an exit
//   outside[code]       [exit, km] for a station beyond an exit, reached without re-entering
export const EXITS = ['ST', 'GER', 'GDA']
export const MAX_GAP = 180   // minutes: estimate only across a scheduled gap of 3 hours or less
export const MAX_KMH = 160   // a resolved route implying more than this is treated as unresolved
export const EXIT_KINDS = ['measured', 'estimated', 'no-report', 'long-gap', 'unresolved', 'incomplete']
// Estimated exits join the headline Exit RT only if validate_exit_estimates.mjs shows a median absolute
// error of 5 minutes or less at every exit. Check of 18 Nov–18 Dec 2026 (31 days, BJD inside the
// division): ST 5 min (1,394 cases), GER 2 min (142), GDA 3 min (547), so they are included and the
// headline shows measured and estimated apart. ST is on the threshold (6 min over 5–18 Dec alone).
export const ESTIMATES_IN_HEADLINE = true

const arrDelay = s => Number.isFinite(s[6]) ? s[6] : Number.isFinite(s[7]) ? s[7] : null
const schAfter = s => Number.isFinite(s[3]) ? s[3] : s[2]   // leaving a halt
const schBefore = s => Number.isFinite(s[2]) ? s[2] : s[3]  // reaching a halt

// Delay where the train leaves the division, measured or estimated.
// kind: measured | estimated | no-report | long-gap | unresolved | incomplete
export function exitPoint(run, distances = {}, exits = EXITS) {
  const x = exitRaw(run, distances, exits)
  return x && { ...x, band: band(x.delay) }
}
function exitRaw(run, distances, exits) {
  const stops = run.stops
  const idx = stops.reduce((a, s, i) => (s[1] ? i : a), -1)
  if (idx < 0) return null
  const last = stops[idx], next = stops[idx + 1]
  const base = { exit: last[0], via: null, time: schAfter(last), lastIn: last[0], firstOut: next ? next[0] : null }
  if (!next && !Number.isFinite(last[3])) {
    const d = Number.isFinite(last[6]) ? last[6] : null
    return { ...base, at: 'terminal', time: last[2], kind: d === null ? 'no-report' : 'measured', delay: d }
  }
  if (exits.includes(last[0])) {
    const d = stopDelay(last)
    return { ...base, at: 'exit-halt', kind: d === null ? 'no-report' : 'measured', delay: d }
  }
  if (!next) return { ...base, at: 'open', kind: 'incomplete', delay: null }
  // No halt at the exit: interpolate between the last halt inside and the first halt outside.
  const via = `${last[0]}→${next[0]}`
  const out = distances.outside?.[next[0]]
  const kmIn = out ? distances.inside?.[last[0]]?.[out[0]] : undefined
  const t1 = schAfter(last), t2 = schBefore(next), gap = t2 - t1
  if (!out || !Number.isFinite(kmIn) || !Number.isFinite(gap) || gap <= 0 || kmIn + out[1] <= 0 ||
      (kmIn + out[1]) / (gap / 60) > MAX_KMH)
    return { ...base, at: 'pass', exit: null, via, kind: 'unresolved', delay: null }
  const share = kmIn / (kmIn + out[1])
  const res = { ...base, at: 'pass', exit: out[0], via, time: t1 + gap * share, share }
  if (gap > MAX_GAP) return { ...res, kind: 'long-gap', delay: null }
  const d1 = stopDelay(last), d2 = arrDelay(next)
  if (d1 === null || d2 === null) return { ...res, kind: 'no-report', delay: null }
  return { ...res, kind: 'estimated', delay: Math.round(d1 + (d2 - d1) * share) }
}

// Departure delay at the origin, for trains that start inside the division.
export function startPoint(run) {
  const first = run.stops[0]
  if (!first || !first[1] || Number.isFinite(first[2]) || !Number.isFinite(first[3])) return null
  const d = Number.isFinite(first[7]) ? first[7] : null
  return { origin: first[0], time: first[3], kind: d === null ? 'no-report' : 'measured', delay: d }
}

const inDate = t => Number.isFinite(t) && t >= 0 && t < 1440

// One row per train for the exit list and one for the start list (on the report date).
export function punctualityEntries(report, distances = {}, exits = EXITS) {
  const out = []
  for (const run of report?.runs || []) {
    if (run.status === 'cancelled' || !Array.isArray(run.stops)) continue
    const inside = run.stops.filter(s => s[1])
    if (!inside.length) continue
    const common = { n: run.n, start: run.start, name: run.name, cat: run.cat, group: categoryGroup(run.cat),
      direction: direction(run.n, inside) }
    const x = exitPoint(run, distances, exits)
    if (x && inDate(x.time)) out.push({ ...common, ...x, list: 'exit', band: band(x.delay) })
    const s = startPoint(run)
    if (s && inDate(s.time)) out.push({ ...common, ...s, list: 'start', band: band(s.delay) })
  }
  return out
}

// Exit RT: right time over trains with a measured or estimated delay, the two also counted apart.
// Start RT: right time over origins with a reported departure.
export function punctuality(list, { direction = '', group = '', withEstimates = ESTIMATES_IN_HEADLINE } = {}) {
  const keep = e => (!direction || e.direction === direction) && (!group || e.group === group)
  const exit = list.filter(e => e.list === 'exit' && keep(e))
  const start = list.filter(e => e.list === 'start' && keep(e))
  const rt = rows => rows.filter(e => e.band === 'right').length
  const measured = exit.filter(e => e.kind === 'measured'), estimated = exit.filter(e => e.kind === 'estimated')
  const routes = {}
  for (const e of exit) if (e.kind === 'unresolved') routes[e.via] = (routes[e.via] || 0) + 1
  const reasons = Object.fromEntries(EXIT_KINDS.slice(2).map(k => [k, exit.filter(e => e.kind === k).length]))
  const started = start.filter(e => e.kind === 'measured')
  return {
    exit: { right: rt(measured) + (withEstimates ? rt(estimated) : 0),
      valid: measured.length + (withEstimates ? estimated.length : 0), withEstimates,
      measured: { right: rt(measured), valid: measured.length },
      estimated: { right: rt(estimated), valid: estimated.length },
      notCounted: exit.length - measured.length - estimated.length, reasons,
      unresolved: Object.entries(routes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) },
    start: { right: rt(started), valid: started.length, noReport: start.length - started.length }
  }
}

// Trains behind the exit or start line, most delayed first; rows without a delay last.
// kind: '' all, 'estimated' only estimated, '-estimated' all but estimated.
export function punctualityTrains(list, which, { direction = '', group = '', kind = '' } = {}) {
  const k = e => !kind || (kind[0] === '-' ? e.kind !== kind.slice(1) : e.kind === kind)
  return list
    .filter(e => e.list === which && k(e) && (!direction || e.direction === direction) && (!group || e.group === group))
    .sort((a, b) => (b.delay ?? -1e9) - (a.delay ?? -1e9) || a.n.localeCompare(b.n))
}
