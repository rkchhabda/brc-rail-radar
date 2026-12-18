// Scheduled-movement engine. Pure functions; no DOM. All times in seconds, IST.
// Leg tuple (see import_wtt.py):
// [number, from, to, start, end, dwellAtTo, mask, source(0 WTT,1 TrainRadar), pathKey, corridor, calendar, evidence, kindAtTo, variant]
export const DAY = 86400
export const IST_OFFSET = 19800
export const istParts = ms => { const local = ms / 1000 + IST_OFFSET, day = Math.floor(local / DAY); return { day, tod: local - day * DAY } }
export const weekday = day => ((day + 4) % 7 + 7) % 7 // 1970-01-01 was a Thursday; Sunday = 0
export const hms = s => { s = ((Math.round(s) % DAY) + DAY) % DAY; return [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map(v => String(v).padStart(2, '0')).join(':') }

// State of one leg at IST day number `day`, time of day `tod`, or null when not running.
// The mask applies to the leg's day 0 (the day of the first printed time of its WTT column,
// or the origin day for TrainRadar fallback). Legs whose start lies on day 1 or 2 therefore
// test the mask of an earlier calendar day: that is the midnight rollover.
export function legState(leg, day, tod) {
  const start = leg[3], end = leg[4], dwell = leg[5], mask = leg[6]
  const j = Math.ceil((start - tod) / DAY)
  const t = tod + j * DAY
  if (t < start || t >= end + dwell) return null
  if (!(mask & (1 << weekday(day - j)))) return null
  const halted = t >= end
  return { t, f: halted ? 1 : (t - start) / (end - start), halted, originDay: day - j }
}

// One marker per train number: WTT beats fallback; then the most recent leg.
export function activeRuns(legs, day, tod) {
  const runs = new Map()
  for (const leg of legs) {
    const s = legState(leg, day, tod)
    if (!s) continue
    const prior = runs.get(leg[0])
    if (!prior || leg[7] < prior.leg[7] || (leg[7] === prior.leg[7] && leg[3] > prior.leg[3])) runs.set(leg[0], { leg, ...s })
  }
  return runs
}

// Polyline helper: cumulative lengths in projected space.
export function measure(pts) {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return { pts, cum, len: cum[cum.length - 1] }
}

// Point and heading at fraction f of travel from `a` to `b`. Stored paths run in sorted-key order.
export function along(m, f, reversed) {
  if (reversed) f = 1 - f
  if (!m || !Array.isArray(m.pts) || !m.pts.length || !Number.isFinite(m.len) || m.len <= 0) {
    const p = m?.pts?.[0] || [0, 0]
    return { x: p[0], y: p[1], angle: 0 }
  }
  const target = Math.max(0, Math.min(1, f)) * m.len
  let lo = 0, hi = m.cum.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m.cum[mid] <= target) lo = mid; else hi = mid }
  const seg = m.cum[hi] - m.cum[lo] || 1, r = (target - m.cum[lo]) / seg
  const p = m.pts[lo], q = m.pts[hi]
  let angle = Math.atan2(q[1] - p[1], q[0] - p[0])
  if (reversed) angle += Math.PI
  return { x: p[0] + (q[0] - p[0]) * r, y: p[1] + (q[1] - p[1]) * r, angle }
}

// Scheduled events at a station inside [now, now + span] (absolute seconds since IST epoch day 0).
export function stationBoard(legs, code, day, tod, span = 7200) {
  const now = day * DAY + tod, out = []
  for (const leg of legs) {
    const [n, a, b, start, end, dwell, mask, src] = leg
    const events = []
    if (a === code) events.push({ at: start, type: 'dep' })
    if (b === code) events.push({ at: end, type: leg[12] === 'pass' ? 'pass' : 'arr', dwell })
    for (const e of events) {
      for (let j = 0; j < 3; j++) {
        const origin = day - j, abs = origin * DAY + e.at
        if (abs < now - 60 || abs > now + span) continue
        if (!(mask & (1 << weekday(origin)))) continue
        out.push({ number: n, type: e.type, abs, dwell: e.dwell || 0, other: e.type === 'dep' ? b : a, src })
      }
    }
  }
  // Collapse arrival + following departure of the same train at the same station.
  out.sort((x, y) => x.abs - y.abs || (x.type === 'dep') - (y.type === 'dep'))
  const seen = new Set()
  return out.filter(e => { const k = e.number + e.type + e.abs; if (seen.has(k)) return false; seen.add(k); return true })
}
