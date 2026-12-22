// NLT (not losing time): the Division's own punctuality. A train is judged between the points where
// the Division receives it and hands it over: the interchanges GDA (Ratlam side), ST (Mumbai side) and
// GER (Ahmedabad side). Delay picked up before GER on the Ahmedabad side, at ADI or between ADI and GER,
// is not the Division's. A train that is received 30 min late and handed over 29 min late has lost no
// time: it is NLT, and punctual for the Division although it is late for the public.
//
// While it runs, the WTT's Engineering Allowance and Traffic Recovery time (allowances.js) still ahead is
// what it can make up. Time in hand = entry delay + allowance ahead − delay now: below zero it can no
// longer be NLT even using every minute of allowance left.

export const INTERCHANGES = ['GDA', 'ST', 'GER']
export const AMBER_SHARE = 0.75          // amber once 75% of the run's EA + TR is used up
const MIN = 60_000

// Where the Division receives and hands over a train, from its timeline rows (trainTimeline: code, arr,
// dep) and the stations shown outside the Division (snapshot meta.outside: ADI, MAN, VTA).
// entry/exit: { code, kind: 'arr' | 'dep' | 'origin' | 'end', index } where index is the last timeline
// row before which the Division's allowances start (entry) or the last row they run to (exit).
export function nltPoints(rows, outside = [], origin = null) {
  const out = new Set(outside)
  const inside = rows.map((r, i) => out.has(r.code) ? -1 : i).filter(i => i >= 0)
  if (!inside.length) return null
  const fi = inside[0], li = inside.at(-1)
  let entry, exit
  // The timeline only holds the stations shown, so its first row is where the train comes into view,
  // which is its origin only when the timetable says so.
  const starts = origin ? origin === rows[fi].code : rows[fi].arr == null
  if (fi > 0) entry = { code: 'GER', kind: 'arr', index: fi - 1 }                 // from the Ahmedabad side
  // received at ST or GDA: the minutes listed there were made up before the Division had the train.
  // A train starting at ST or GDA is received at its departure (the neighbouring division starts it).
  else if (INTERCHANGES.includes(rows[0].code)) entry = { code: rows[0].code, kind: starts ? 'dep' : 'arr', index: 0 }
  else if (starts) entry = { code: rows[0].code, kind: 'origin', index: 0 }      // starts inside: must start right time
  else entry = { code: rows[0].code, kind: 'arr', index: 0 }                      // comes in elsewhere (branch end)
  if (li < rows.length - 1) exit = { code: 'GER', kind: 'dep', index: li + 1 }    // to the Ahmedabad side
  else if (INTERCHANGES.includes(rows[li].code)) exit = { code: rows[li].code, kind: 'dep', index: li }
  else exit = { code: rows[li].code, kind: 'end', index: li }                     // ends inside: judged on arrival
  if (exit.index <= entry.index && entry.kind !== 'origin') return null
  return { entry, exit }
}

// EA + TR minutes at timeline rows after row i, up to and including row j (each station once).
export function allowanceBetween(rows, allow, i, j) {
  if (!allow) return 0
  const seen = new Set()
  let sum = 0
  for (let k = Math.max(i + 1, 0); k <= j && k < rows.length; k++) {
    const code = rows[k].code, a = allow.get(code)
    if (a && !seen.has(code)) { seen.add(code); sum += a.ea + a.tr }
  }
  return sum
}

const late = (act, sch) => act != null && sch != null ? Math.round((act - sch) / MIN) : null

// One train's NLT state.
//   rows: timeline rows; visits: Map(code → { schArr, schDep, actArr, actDep } in ms) from the NTES boards;
//   allow: Map(code → { ea, tr }) or undefined; current: { code, delay } (latest report), or null.
// Returns null when the train is not (yet) judged, e.g. no time at its entry point.
// final: the run is over (it has left the Division), so an arrival at the exit stands for the hand-over.
export function nltState({ rows, visits, allow, current, outside = [], origin = null, final = false }) {
  const pts = nltPoints(rows, outside, origin)
  if (!pts) return null
  const { entry, exit } = pts
  const v = visits.get(entry.code)
  let entryDelay
  if (entry.kind === 'origin') entryDelay = 0
  else if (entry.kind === 'arr') entryDelay = late(v?.actArr, v?.schArr) ?? late(v?.actDep, v?.schDep) ?? null  // only a departure logged
  else entryDelay = late(v?.actDep, v?.schDep) ?? null
  if (entryDelay == null) return { status: 'waiting', entry, exit, reason: `no time at ${entry.code} yet` }
  entryDelay = Math.max(0, entryDelay)                  // an early train is received right time
  const total = allowanceBetween(rows, allow, entry.index, exit.index)
  // Handed over: judged.
  const x = visits.get(exit.code)
  const exitDelay = exit.kind === 'end' ? late(x?.actArr, x?.schArr) : (late(x?.actDep, x?.schDep) ?? (x?.schDep == null || final ? late(x?.actArr, x?.schArr) : null))
  if (exitDelay != null && exit.code !== entry.code) {
    const lost = Math.max(0, exitDelay) - entryDelay
    return { status: lost > 0 ? 'lost' : 'nlt', entry, exit, entryDelay, exitDelay, lost, total }
  }
  if (!current || !Number.isFinite(current.delay)) return { status: 'waiting', entry, exit, entryDelay, total, reason: 'no running report' }
  let at = rows.findIndex(r => r.code === current.code)
  if (at < 0) at = Math.max(entry.index, 0)
  const ahead = allowanceBetween(rows, allow, Math.max(at, entry.index), exit.index)
  const now = Math.max(0, current.delay)
  const inHand = entryDelay + ahead - now
  const projected = Math.max(0, now - ahead)
  const used = total > 0 ? (total - inHand) / total : (now > entryDelay ? 1 : 0)
  const status = inHand < 0 ? 'red' : now > entryDelay && used >= AMBER_SHARE ? 'amber' : 'ok'
  return { status, entry, exit, entryDelay, delay: now, ahead, total, inHand, projected, used }
}

// The Division's punctuality so far today: each train once, judged when it has left the Division (or
// reached its terminal inside) since 00:00 IST. `judged`: [{ n, state, exitAt }] from nltState.
export function daySummary(judged, fromMs) {
  const best = new Map()
  for (const j of judged) {
    if (!j?.state || !['nlt', 'lost'].includes(j.state.status) || !(j.exitAt >= fromMs)) continue
    const prior = best.get(j.n)
    if (!prior || j.exitAt > prior.exitAt) best.set(j.n, j)
  }
  const list = [...best.values()].sort((a, b) => b.exitAt - a.exitAt)
  const lost = list.filter(j => j.state.status === 'lost').length
  return { list, crossed: list.length, lost, nlt: list.length - lost,
    pct: list.length ? Math.round(1000 * (list.length - lost) / list.length) / 10 : null }
}
