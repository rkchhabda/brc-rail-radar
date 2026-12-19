// 30-day trend, chronic losers and train history from the public daily records (docs/actuals).
// Pure functions; no DOM. Built on the same functions as the Yesterday view and the daily report,
// so a day's figures here are the figures that day's Yesterday view shows.
import { entries, table, punctualityEntries, punctuality, exitPoint, startPoint } from './yesterday.js?v=y3'
import { boardLoss, boardTable, context, trainPieces, LOSS_THRESHOLD } from './board-loss.js?v=b1'
import { MONITORING_GROUPS } from './network-config.js?v=lines1'

export const CHRONIC_DAYS = 5 // a train losing time on the same board on this many days is listed

const isReport = r => r && r.meta && /^\d{4}-\d\d-\d\d$/.test(r.meta.date || '')
const byDate = (a, b) => a.meta.date.localeCompare(b.meta.date)

// One day's headline figures per board and for the division.
export function daySummary(report, exitDistances, ctx, groups = MONITORING_GROUPS) {
  const bands = table(entries(report, groups), { groups })
  const loss = boardTable(boardLoss(report, ctx), { groups })
  const p = punctuality(punctualityEntries(report, exitDistances))
  const pick = (b, l) => ({
    total: b.total, right: b.right, valid: b.total - b['no-report'],
    lost: round1(l.lost), made: round1(l.made), net: round1(l.net), losing: l.losing
  })
  const boards = {}
  groups.forEach((g, i) => { boards[g.id] = pick(bands.boards[i], loss.boards[i]) })
  return {
    date: report.meta.date, provisional: !!report.meta.provisional, runs: report.meta.runs ?? null,
    boards, division: pick(bands.division, loss.division),
    exit: { right: p.exit.right, valid: p.exit.valid, measured: p.exit.measured, estimated: p.exit.estimated },
    start: { right: p.start.right, valid: p.start.valid }
  }
}

// Trains that lost LOSS_THRESHOLD minutes or more on the same board on `minDays` or more days.
// lossLists: [{ date, list }] where list is boardLoss() for that date.
export function chronicLosers(lossLists, { minDays = CHRONIC_DAYS, threshold = LOSS_THRESHOLD } = {}) {
  const by = new Map()
  for (const { date, list } of lossLists) {
    for (const r of list) {
      if (r.board === 'division' || !(r.net >= threshold)) continue
      const key = r.n + '|' + r.board
      const c = by.get(key) || by.set(key, { n: r.n, name: r.name, cat: r.cat, group: r.group, board: r.board, dates: new Set(), net: 0 }).get(key)
      if (!c.dates.has(date)) c.dates.add(date)
      c.net += r.net
    }
  }
  return [...by.values()]
    .map(c => ({ ...c, dates: [...c.dates].sort(), days: c.dates.size, net: round1(c.net), average: round1(c.net / c.dates.size) }))
    .filter(c => c.days >= minDays)
    .sort((a, b) => b.days - a.days || b.net - a.net || a.n.localeCompare(b.n) || a.board.localeCompare(b.board))
}

// Everything the trend page needs, from all daily reports at once.
export function buildTrend(reports, exitDistances = {}, boardDistances = {}, groups = MONITORING_GROUPS) {
  const ctx = context(boardDistances, exitDistances, { groups })
  const days = reports.filter(isReport).sort(byDate)
  const lossLists = days.map(r => ({ date: r.meta.date, list: boardLoss(r, ctx) }))
  return {
    format: 'brc-rail-radar-trend/1',
    boards: groups.map(g => ({ id: g.id, name: g.name })),
    lossThreshold: LOSS_THRESHOLD, chronicDays: CHRONIC_DAYS,
    days: days.map(r => daySummary(r, exitDistances, ctx, groups)),
    chronic: chronicLosers(lossLists)
  }
}

// One row per run of a train across all reports: delay at each division halt, net per board,
// exit and start. A run that touches two report dates appears in both reports; it is listed once.
export function trainHistory(reports, number, exitDistances = {}, ctx = context({}, {}), groups = MONITORING_GROUPS) {
  const runs = new Map()
  for (const r of reports.filter(isReport).sort(byDate)) {
    for (const run of r.runs || []) if (run.n === number && !runs.has(run.start)) runs.set(run.start, run)
  }
  return [...runs.values()].sort((a, b) => a.start.localeCompare(b.start)).map(run => {
    const halts = (run.stops || []).filter(s => s[1]).map(s => ({
      code: s[0], arr: Number.isFinite(s[6]) ? s[6] : null, dep: Number.isFinite(s[7]) ? s[7] : null
    }))
    const row = { start: run.start, name: run.name, cat: run.cat, status: run.status, halts, boards: {}, division: null,
      exit: null, origin: null, estimatedSplit: false, notAttributed: false }
    if (run.status === 'cancelled') return row
    let total = 0, any = false
    for (const p of trainPieces(run, ctx)) {
      if (p.kind === 'boundary') continue
      any = true
      total += p.minutes
      if (p.basis === 'estimated split') row.estimatedSplit = true
      if (!p.board) { row.notAttributed = true; continue }
      row.boards[p.board] = (row.boards[p.board] || 0) + p.minutes
    }
    for (const g of groups) if (g.id in row.boards) row.boards[g.id] = round1(row.boards[g.id])
    row.division = any ? round1(total) : null
    const x = exitPoint(run, exitDistances)
    if (x) row.exit = { at: x.exit || x.via, kind: x.kind, delay: x.delay }
    const s = startPoint(run)
    if (s) row.origin = { at: s.origin, kind: s.kind, delay: s.delay }
    return row
  })
}

function round1(v) { return Number.isFinite(v) ? Math.round(v * 10) / 10 : v }
