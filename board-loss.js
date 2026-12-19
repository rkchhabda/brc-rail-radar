// Minutes lost and made up per control board, from the public daily records (docs/actuals).
// Pure functions; no DOM.
//
// Each train's reported delays inside the division form a chain of checkpoints: the arrival
// and departure delay at every halt. The change between two checkpoints is a piece:
//   running piece  arrival delay at the next halt − departure delay at this halt
//   halt piece     departure delay − arrival delay at the same halt
// The pieces add up exactly to the train's total change (last delay − first delay).
//
// Attribution to boards (MONITORING_GROUPS in network-config.js):
//   - A running piece follows itinerary(a, b); each pair of neighbouring stations belongs to the
//     board whose path holds it. A piece on one board is exact; a piece across boards is split
//     by track km (board-distances.json) and labelled "estimated split".
//   - A missing delay at a halt is bridged: the piece runs to the next reported delay. Halts that
//     are on no board path (between two board stations) are passed over in the same way.
//   - A halt at a station shared by boards goes to the board the train came from, or for the
//     train's first halt in the division, the board of its next running piece.
//   - No known route or no km: "not attributed".
// Boundary pieces (entry or exit through ST, GER or GDA without a halt) are estimated with
// exitPoint() and kept apart: they are not added to lost, made up or net.
import { MONITORING_GROUPS, itinerary as networkItinerary } from './network-config.js?v=lines1'
import { exitPoint, categoryGroup, direction } from './yesterday.js?v=y3'

export const LOSS_THRESHOLD = 5 // minutes: "trains losing 5+ minutes"

const key = (a, b) => (a < b ? a + '-' + b : b + '-' + a)

// Board of each pair of neighbouring stations, and the stations shared by several boards.
export function boardIndex(groups = MONITORING_GROUPS) {
  const edges = new Map(), seen = new Map()
  for (const g of groups) {
    for (const path of g.paths) for (let i = 1; i < path.length; i++) edges.set(key(path[i - 1], path[i]), g.id)
    for (const s of g.stations) seen.set(s, (seen.get(s) || new Set()).add(g.id))
  }
  const shared = new Set([...seen].filter(([, ids]) => ids.size > 1).map(([s]) => s))
  const only = new Map([...seen].filter(([, ids]) => ids.size === 1).map(([s, ids]) => [s, [...ids][0]]))
  return { edges, shared, only }
}

// Route between two halts as [[a, b, board, km], ...], or null when a pair has no board or km.
function route(codes, ctx) {
  const out = []
  for (let i = 1; i < codes.length; i++) {
    const a = codes[i - 1], b = codes[i], board = ctx.index.edges.get(key(a, b)), km = ctx.km[key(a, b)]
    if (!board || !Number.isFinite(km)) return null
    out.push([a, b, board, km])
  }
  return out.length ? out : null
}

// Stations passed between halts, joining itinerary() of each consecutive pair of halts.
function through(halts, ctx) {
  const codes = [halts[0]]
  for (let i = 1; i < halts.length; i++) codes.push(...ctx.itinerary(halts[i - 1], halts[i]).slice(1))
  return codes
}

// Share minutes over boards in proportion to km on each.
function split(minutes, legs) {
  const total = legs.reduce((s, l) => s + l[3], 0), by = new Map()
  for (const l of legs) by.set(l[2], (by.get(l[2]) || 0) + l[3])
  return [...by].map(([board, km]) => ({ board, minutes: total > 0 ? minutes * km / total : 0, km }))
}

const sch = (s, type) => type === 'arr' ? s[2] : s[3]

// Pieces of one train: [{ kind: running|halt|boundary, board, minutes, basis, from, to, time }].
// basis: exact | estimated split | not attributed | boundary estimate
export function trainPieces(run, ctx) {
  const stops = run.stops || []
  const inside = stops.map((s, i) => [s, i]).filter(([s]) => s[1])
  const checks = []
  for (const [s, i] of inside) {
    if (Number.isFinite(s[2]) && Number.isFinite(s[6])) checks.push({ i, code: s[0], type: 'arr', delay: s[6], time: s[2] })
    if (Number.isFinite(s[3]) && Number.isFinite(s[7])) checks.push({ i, code: s[0], type: 'dep', delay: s[7], time: s[3] })
  }
  const pieces = []
  const insideIdx = inside.map(([, i]) => i)
  // Board of the stretch of track a halt is reached on, or left on when it is the first halt.
  const haltBoard = i => {
    const code = stops[i][0]
    if (ctx.index.only.has(code) && !ctx.index.shared.has(code)) return ctx.index.only.get(code)
    const k = insideIdx.indexOf(i)
    const prev = insideIdx[k - 1], next = insideIdx[k + 1]
    const leg = prev !== undefined ? route(ctx.itinerary(stops[prev][0], code), ctx)?.at(-1)
      : next !== undefined ? route(ctx.itinerary(code, stops[next][0]), ctx)?.[0] : null
    return leg ? leg[2] : null
  }
  for (let k = 1; k < checks.length; k++) {
    const a = checks[k - 1], b = checks[k], minutes = b.delay - a.delay
    const base = { from: a.code, to: b.code, time: b.time, minutes }
    if (a.i === b.i) {
      const board = haltBoard(a.i)
      pieces.push(board ? { ...base, kind: 'halt', board, basis: 'exact' } : { ...base, kind: 'halt', board: null, basis: 'not attributed' })
      continue
    }
    const halts = stops.slice(a.i, b.i + 1)
    const bridged = halts.length > 2 || a.type === 'arr' || b.type === 'dep'
    // Halts outside the board lists (small halts such as HAT or BJD between board stations) are passed
    // over: the route joins the board stations on either side.
    const legs = route(through(halts.filter(s => s[1]).map(s => s[0]), ctx), ctx)
    if (!legs) { pieces.push({ ...base, kind: 'running', board: null, basis: 'not attributed', bridged }); continue }
    const parts = split(minutes, legs)
    const basis = parts.length > 1 ? 'estimated split' : 'exact'
    for (const p of parts) pieces.push({ ...base, kind: 'running', board: p.board, minutes: p.minutes, km: p.km, basis, bridged })
  }
  // Boundary pieces: inside part of an entry or exit through ST, GER or GDA without a halt there.
  const boundary = (x, inCode, inDelay, entry) => {
    if (!x || x.at !== 'pass' || x.kind !== 'estimated' || !Number.isFinite(inDelay)) return
    const minutes = entry ? inDelay - x.delay : x.delay - inDelay
    const legs = route(entry ? ctx.itinerary(x.exit, inCode) : ctx.itinerary(inCode, x.exit), ctx)
    const base = { kind: 'boundary', from: entry ? x.exit : inCode, to: entry ? inCode : x.exit, time: x.time, minutes }
    if (!legs) { pieces.push({ ...base, board: null, basis: 'not attributed' }); return }
    for (const p of split(minutes, legs)) pieces.push({ ...base, board: p.board, minutes: p.minutes, basis: 'boundary estimate' })
  }
  if (inside.length) {
    const [last] = inside.at(-1)
    boundary(exitPoint(run, ctx.distances), last[0], Number.isFinite(last[7]) ? last[7] : last[6], false)
    const [first] = inside[0]
    if (Number.isFinite(first[2])) boundary(entryPoint(run, ctx.distances), first[0], Number.isFinite(first[6]) ? first[6] : first[7], true)
  }
  return pieces
}

// Entry through ST, GER or GDA: exitPoint() on the run reversed in time.
export function entryPoint(run, distances) {
  const flip = s => [s[0], s[1], Number.isFinite(s[3]) ? -s[3] : null, Number.isFinite(s[2]) ? -s[2] : null, s[5], s[4], s[7], s[6]]
  const x = exitPoint({ ...run, stops: [...run.stops].reverse().map(flip) }, distances)
  return x && { ...x, time: Number.isFinite(x.time) ? -x.time : x.time }
}

// Total change of a train inside the division (last reported delay − first), for checks.
export function totalChange(run) {
  const d = []
  for (const s of run.stops || []) if (s[1]) {
    if (Number.isFinite(s[2]) && Number.isFinite(s[6])) d.push(s[6])
    if (Number.isFinite(s[3]) && Number.isFinite(s[7])) d.push(s[7])
  }
  return d.length > 1 ? d.at(-1) - d[0] : 0
}

export function context(boardDistances, exitDistances = {}, { groups = MONITORING_GROUPS, itinerary = networkItinerary } = {}) {
  return { km: boardDistances?.km || {}, distances: exitDistances, index: boardIndex(groups), itinerary }
}

const onDate = t => Number.isFinite(t) && t >= 0 && t < 1440

// Per train and board on the report date: { n, start, board, net, lost, made, boundary, basis, ... }
// board 'division' holds the train's whole change (attributed or not).
export function boardLoss(report, ctx) {
  const out = []
  for (const run of report?.runs || []) {
    if (run.status === 'cancelled' || !Array.isArray(run.stops)) continue
    const inside = run.stops.filter(s => s[1])
    if (!inside.length) continue
    const pieces = trainPieces(run, ctx).filter(p => onDate(p.time))
    if (!pieces.length) continue
    const common = { n: run.n, start: run.start, name: run.name, cat: run.cat, group: categoryGroup(run.cat),
      direction: direction(run.n, inside) }
    const rows = new Map()
    const row = board => rows.get(board) || rows.set(board, { ...common, board, net: 0, lost: 0, made: 0, boundary: 0,
      estimated: 0, magnitude: 0, notAttributed: 0, pieces: [] }).get(board)
    for (const p of pieces) {
      const targets = p.kind === 'boundary' ? [p.board || null] : [p.board, 'division']
      for (const b of targets) {
        if (!b) continue
        const r = row(b)
        r.pieces.push(p)
        if (p.kind === 'boundary') { r.boundary += p.minutes; continue }
        r.net += p.minutes
        if (p.minutes > 0) r.lost += p.minutes; else r.made -= p.minutes
        r.magnitude += Math.abs(p.minutes)
        if (p.basis === 'estimated split') r.estimated += Math.abs(p.minutes)
        if (p.basis === 'not attributed') r.notAttributed += p.minutes
      }
    }
    for (const r of rows.values()) {
      r.basis = r.notAttributed ? 'partly not attributed' : r.estimated ? (r.estimated === r.magnitude ? 'estimated split' : 'partly estimated split') : 'exact'
      if (r.pieces.every(p => p.kind === 'boundary')) r.basis = 'boundary estimate only'
      out.push(r)
    }
  }
  return out
}

// Totals per board and for the division. Lost / made up add up each train's net on the board.
export function boardTable(list, { direction: dir = '', group = '', groups = MONITORING_GROUPS } = {}) {
  const keep = e => (!dir || e.direction === dir) && (!group || e.group === group)
  const total = board => {
    const rows = list.filter(e => e.board === board && keep(e))
    const t = { trains: 0, lost: 0, made: 0, net: 0, losing: 0, estimated: 0, magnitude: 0, boundary: 0, notAttributed: 0, notAttributedTrains: 0 }
    for (const r of rows) {
      const counted = r.pieces.some(p => p.kind !== 'boundary')
      if (counted) t.trains++
      if (r.net > 0) t.lost += r.net; else t.made -= r.net
      t.net += r.net
      if (r.net >= LOSS_THRESHOLD) t.losing++
      t.estimated += r.estimated; t.magnitude += r.magnitude; t.boundary += r.boundary
      if (r.notAttributed) { t.notAttributed += r.notAttributed; t.notAttributedTrains++ }
    }
    t.estimatedShare = t.magnitude ? t.estimated / t.magnitude : null
    return t
  }
  return { boards: groups.map(g => ({ id: g.id, name: g.name, title: g.description, ...total(g.id) })), division: total('division') }
}

// Trains behind a board row (or the division row when board is ''), most minutes lost first.
export function boardTrains(list, board, { direction: dir = '', group = '' } = {}) {
  return list
    .filter(e => e.board === (board || 'division') && (!dir || e.direction === dir) && (!group || e.group === group))
    .sort((a, b) => b.net - a.net || a.n.localeCompare(b.n))
}

// Board net per train for the existing Yesterday list: key `${n}|${start}|${board}`.
export function netIndex(list) {
  return new Map(list.filter(e => e.pieces.some(p => p.kind !== 'boundary')).map(e => [`${e.n}|${e.start}|${e.board}`, e.net]))
}
