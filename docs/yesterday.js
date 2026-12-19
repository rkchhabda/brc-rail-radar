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
function direction(number, stops) {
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
