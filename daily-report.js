// Daily division report for officers' PCs, opened from the Yesterday view.
// Pure composition of yesterday.js and board-loss.js results; no DOM, no new dependencies.
// All figures are computed from the same lists the Yesterday view displays, so they match it exactly.
//
// Inputs:
//   report   - the daily report object { meta: { date, provisional, source, licence, attribution,
//               files, built_at, runs }, runs: [...] }
//   entries  - yesterday.entries(report)   (train x board bands + division)
//   punctList- yesterday.punctualityEntries(report, distances)
//   lossList - boardLoss(report, context(boardDistances, exitDistances))
//
// Output object with six sections, top to bottom:
//   1. header         date, provisional flag, source/attribution, daily files used, build time
//   2. division       exit RT (measured/estimated apart), right-time start, band table per board + DIVISION
//   3. loss           time lost by board: lost, made up, net, 5+ trains, estimated-split share,
//                      boundary and not-attributed minutes apart
//   4. top            10 trains that lost most time in the division, with the board where each lost most
//   5. groups         exit RT and right-time start per pink/red/blue (plus unclassified) group
//   6. footnotes      right time, NR, estimates, splits explained in one line each
import {
  entries as yesterdayEntries, table as bandTable, punctuality, punctualityEntries,
  categoryGroup, BANDS
} from './yesterday.js?v=y3'
import { boardLoss, boardTable, context, LOSS_THRESHOLD } from './board-loss.js?v=b1'
import { MONITORING_GROUPS } from './network-config.js?v=lines1'

const BOARD_NAME = Object.fromEntries([...MONITORING_GROUPS.map(g => [g.id, g.name]), ['division', 'Division']])

export const BAND_LABEL = { right: 'TR', 'late-10': '1–10', 'late-30': '11–30', 'late-31': '>30', 'no-report': 'NR' }
export const BAND_KEY = { TR: 'right', '1–10': 'late-10', '11–30': 'late-30', '>30': 'late-31', NR: 'no-report' }
export const GROUP_LABEL = { premium: 'Premium (pink)', express: 'Express (red)', local: 'Local (blue)', unknown: 'Unclassified' }
export const GROUP_ORDER = ['premium', 'express', 'local', 'unknown']

const BASIS_LABEL = {
  exact: 'exact',
  'estimated split': 'estimated split',
  'partly estimated split': 'partly est. split',
  'partly not attributed': 'partly not attributed',
  'boundary estimate only': 'boundary estimate only'
}

const f1 = v => Number.isFinite(v) ? v.toFixed(1) : '—'
const fNet = v => Number.isFinite(v) ? (v > 0.05 ? '+' : v < -0.05 ? '−' : '') + v.toFixed(1) : '—'

// Top trains that lost most time in the division, most minutes lost first.
// Each train's division row must have a positive net. lostBoard is the board (excluding the
// DIVISION total) on which that train's net was largest; falls back to DIVISION.
export function topLostTrains(lossList, limit = 10) {
  const byTrain = new Map()
  for (const r of lossList || []) {
    const key = `${r.n}|${r.start}` // one train number can have two runs on one report date
    let t = byTrain.get(key)
    if (!t) {
      t = { n: r.n, start: r.start, name: r.name, cat: r.cat, group: r.group,
        direction: r.direction, rows: [] }
      byTrain.set(key, t)
    }
    t.rows.push(r)
  }
  const out = []
  for (const t of byTrain.values()) {
    const div = t.rows.find(r => r.board === 'division')
    if (!div || !(div.net > 0)) continue
    let best = null
    for (const r of t.rows) {
      if (r.board === 'division') continue
      if (r.net > 0 && (!best || r.net > best.net || (r.net === best.net && r.board < best.board)))
        best = r
    }
    out.push({ ...t, divisionNet: div.net,
      lostBoard: best ? best.board : 'division', lostBoardNet: best ? best.net : div.net })
  }
  out.sort((a, b) => b.divisionNet - a.divisionNet || a.n.localeCompare(b.n) || a.start.localeCompare(b.start))
  return out.slice(0, limit)
}

// ---------------------------------------------------------------- shifts
// Shift reports: 1 = 00:00–08:00, 2 = 08:00–16:00, 3 = 16:00–24:00 IST. Each train run belongs to the
// shift in which it leaves the division: the scheduled time of its last halt inside the division
// (where its punctuality is judged). A run is therefore counted in exactly one shift of the day.
export const SHIFTS = [
  { id: 1, label: '00:00–08:00', from: 0, to: 480 },
  { id: 2, label: '08:00–16:00', from: 480, to: 960 },
  { id: 3, label: '16:00–24:00', from: 960, to: 1440 }
]
export function shiftOf(run) {
  const inside = (run?.stops || []).filter(s => s[1])
  const last = inside.at(-1)
  if (!last) return 0
  const t = Number.isFinite(last[3]) ? last[3] : last[2]
  if (!Number.isFinite(t)) return 0
  return t < 480 ? 1 : t < 960 ? 2 : 3
}
export function shiftReport(report, id) {
  const shift = SHIFTS.find(x => x.id === id)
  if (!shift || !report) return report
  const runs = (report.runs || []).filter(r => shiftOf(r) === id)
  return { ...report, meta: { ...report.meta, runs: runs.length, shift: shift.id, shiftLabel: shift.label }, runs }
}

export function buildDailyReport(report, entries, punctList, lossList) {
  const meta = report && report.meta ? report.meta : {}
  const date = meta.date || ''
  const provisional = !!meta.provisional
  const source = meta.source || ''
  const licence = meta.licence || ''
  const attribution = meta.attribution || ''
  const files = Array.isArray(meta.files) ? meta.files : []
  const builtAt = meta.built_at || ''
  const runs = Number.isFinite(meta.runs) ? meta.runs : 0

  // ---------------------------------------------------------------- section 2: division summary
  const p = punctuality(punctList || [])
  const exit = p.exit
  const start = p.start

  const bands = bandTable(entries || [])
  const boardBands = bands.boards.map(b => ({
    id: b.id, name: b.name, title: b.title, total: b.total,
    TR: b.right, '1–10': b['late-10'], '11–30': b['late-30'], '>30': b['late-31'], NR: b['no-report'],
    valid: b.total - b['no-report']
  }))
  const d = bands.division
  const divisionRow = {
    total: d.total, TR: d.right, '1–10': d['late-10'], '11–30': d['late-30'], '>30': d['late-31'], NR: d['no-report'],
    valid: d.total - d['no-report']
  }

  // ---------------------------------------------------------------- section 3: time lost by board
  const loss = boardTable(lossList || [])
  const lossBoards = loss.boards.map(b => ({
    id: b.id, name: b.name, title: b.title, trains: b.trains,
    lost: b.lost, made: b.made, net: b.net, losing: b.losing,
    estimated: b.estimated, magnitude: b.magnitude,
    estimatedShare: b.estimatedShare,
    boundary: b.boundary, notAttributed: b.notAttributed, notAttributedTrains: b.notAttributedTrains
  }))
  const divisionLoss = loss.division

  // ---------------------------------------------------------------- section 4: top division losers
  const top = topLostTrains(lossList || [])

  // ---------------------------------------------------------------- section 5: per colour group
  const groupResults = GROUP_ORDER.map(g => {
    const pg = punctuality(punctList || [], { group: g })
    return { group: g, label: GROUP_LABEL[g], exit: pg.exit, start: pg.start }
  })

  // ---------------------------------------------------------------- section 6: footnotes
  const footnotes = [
    'Right time = 0 minutes late or less. A train is banded at its last halt on a board, and in the division at its last halt in the division.',
    'NR (no reported time) is never counted as right time.',
    'Estimates: where a train does not halt at ST, GER or GDA, its exit delay is interpolated between the last halt inside the division and the first halt outside, in proportion to track distance, only across a scheduled gap of 3 hours or less. Estimated exits join the headline Exit RT only while validate_exit_estimates.mjs shows a median absolute error of 5 minutes or less at every exit; otherwise they are shown on their own line and kept out of the headline.',
    'Splits: time lost on a section crossing two boards is split between the boards in proportion to track km on each board (standing in for scheduled running time) and is labelled "estimated split". Boundary pieces (entry or exit through ST, GER or GDA without a halt there) are boundary estimates and are kept out of Lost, Made up and Net.',
    'Minutes are delay changes between reported halts. A halt at a station shared by two boards counts against the board the train came from; for a train\'s first halt in the division, against the next board.'
  ]

  const shift = meta.shift ? { id: meta.shift, label: meta.shiftLabel } : null
  return { date, provisional, source, licence, attribution, files, builtAt, runs, shift,
    exit, start, boardBands, divisionRow, lossBoards, divisionLoss, top, groupResults, footnotes }
}

export function buildDailyReportCSV(report, entries, punctList, lossList) {
  const d = buildDailyReport(report, entries, punctList, lossList)
  const exitBy = new Map(), startBy = new Map()
  for (const e of punctList || []) {
    const key = `${e.n}|${e.start}`
    if (e.list === 'exit') exitBy.set(key, e)
    else if (e.list === 'start') startBy.set(key, e)
  }
  const top10 = new Set(d.top.map(t => `${t.n}|${t.start}`))

  const esc = (v, force = false) => {
    const s = String(v == null ? '' : v)
    return (force || /[",\n\r]/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const num = v => Number.isFinite(v) ? v.toFixed(1) : '—'
  // ="09012" makes Excel keep the leading zero; quotes alone do not.
  const excelText = v => '"=""' + String(v ?? '').replace(/"/g, '') + '"""'

  const lines = []
  lines.push('Train,Start,Name,Category,Group,Direction,Board,Lost,Made up,Net,Basis,In top 10 division losers,Exit kind,Exit delay,Start kind,Start delay')
  for (const r of lossList || []) {
    const key = `${r.n}|${r.start}`
    const ex = exitBy.get(key), st = startBy.get(key)
    lines.push([
      excelText(r.n), esc(r.start), esc(r.name), esc(r.cat), esc(r.group),
      esc(r.direction === 'UNASSIGNED' ? '–' : r.direction), esc(BOARD_NAME[r.board] || r.board),
      num(r.lost), num(r.made), num(r.net), esc(BASIS_LABEL[r.basis] || r.basis),
      top10.has(key) ? 'Yes' : 'No',
      esc(ex ? ex.kind : ''), num(ex ? ex.delay : null),
      esc(st ? st.kind : ''), num(st ? st.delay : null)
    ].join(','))
  }
  // UTF-8 BOM so Excel opens it as UTF-8; train numbers are written as ="..." so leading zeros survive.
  return '\uFEFF' + lines.join('\n') + '\n'
}

// Re-export the pure building blocks so consumers can cross-check figures against the Yesterday view.
export { yesterdayEntries, bandTable, punctuality, punctualityEntries, boardLoss, boardTable, context, topLostTrains as topDivisionLosers }
