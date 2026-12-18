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
export function stationBoard(legs, code, day, tod, span = 7200, lookback = 60) {
  const now = day * DAY + tod, out = []
  for (const leg of legs) {
    const [n, a, b, start, end, dwell, mask, src] = leg
    const events = []
    if (a === code) events.push({ at: start, type: 'dep' })
    if (b === code) events.push({ at: end, type: leg[12] === 'pass' ? 'pass' : 'arr', dwell })
    for (const e of events) {
      for (let origin = Math.ceil((now-lookback-e.at)/DAY); origin <= Math.floor((now+span-e.at)/DAY); origin++) {
        const abs = origin * DAY + e.at
        if (abs < now - lookback || abs > now + span) continue
        if (!(mask & (1 << weekday(origin)))) continue
        out.push({ origin, variant:leg[13], number: n, type: e.type, abs, dwell: e.dwell || 0, other: e.type === 'dep' ? b : a, src })
      }
    }
  }
  // Preserve arrivals and departures separately, removing duplicate leg records.
  out.sort((x, y) => x.abs - y.abs || (x.type === 'dep') - (y.type === 'dep'))
  const seen = new Set()
  return out.filter(e => { const k = [e.number,e.origin,e.type,e.abs,e.variant].join("/"); if (seen.has(k)) return false; seen.add(k); return true })
}

// Phase 1E.2. Rounded km from public timetable columns, used only to
// cross-check mapped line lengths. Each row has a separate zero. See PHASE_1E2.md.
const references = [
  {URN:4,KSE:7,GTX:11,SYN:14,KIM:24,KSB:31,PAO:40,AKV:50,BH:59,CVJ:65,NIU:71,VRE:78,PLJ:85,LKD:92,MYG:100,ITA:112,VRM:115,MPR:121,VS:127,BRC:130},
  {BRC:0,BJW:7,RNO:13,NDR:15,VDA:20,ADD:25,VXD:29,ANND:35,UTD:49,ND:54,GTE:63,MHD:72,NEP:76,KANJ:79,GER:87},
  {BRC:0,CYI:8,SMLA:27,CPN:38,DRL:50,KRSA:63,GDA:74},
  {ANND:0,VLYN:6,KRYR:8,AGAS:13,BHAL:16,PTD:22,PNDR:28,NTN:32,TRP:36,YVP:40,SAY:44,KLWD:48,CBY:53},
  {ANND:0,SNA:6,BAJ:11,UMH:22,DK:30,SVL:52,TBA:55,TUWA:64,VKG:72,GDA:79},
  {MTSI:50,PLRD:63,CTD:73,PQT:80,TJH:87,PAVI:94,SSKL:98,JBU:104,BDE:109,JJW:117,CCP:123,SAK:129,AMLP:134,VAN:137,DB:144,PRTN:172}
]
function arc([x,y],[u,v]) {
  const rad = Math.PI / 180
  const h = Math.sin((v-y)*rad/2)**2 + Math.cos(y*rad)*Math.cos(v*rad)*Math.sin((u-x)*rad/2)**2
  return 12742 * Math.asin(Math.sqrt(h))
}
export function checkedDistances({paths, stations}) {
  const lengths = new Map()
  for (const [k,p] of Object.entries(paths)) {
    const [a,b] = k.split('-')
    const ref = references.filter(t => Object.hasOwn(t,a) && Object.hasOwn(t,b))
    if (ref.length !== 1 || !stations[a] || !stations[b] || !Array.isArray(p) || p.length < 3) continue
    if (!p.every(pt => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))) continue
    if (arc(p[0],stations[a]) > 0.3 || arc(p.at(-1),stations[b]) > 0.3) continue
    const km = p.slice(1).reduce((sum,pt,i) => sum + arc(p[i],pt),0)
    const expected = Math.abs(ref[0][a]-ref[0][b])
    if (km > 0 && Math.abs(km - expected) <= Math.min(1.1, expected * 0.15)) lengths.set(k,km)
  }
  return lengths
}

export function averageKmh(km, seconds) {
  if (!(Number.isFinite(km) && km > 0 && Number.isFinite(seconds) && seconds > 0)) return null
  const value = km * 3600 / seconds
  return value <= 180 ? value : null
}

// Durations in seconds, observation timestamps in Unix milliseconds.
export function performanceFor(legs, lengths, report, originDay) {
  const segments = [], halts = []
  const usable = report && !report.old && !report.cancelled &&
    report.date === new Date(originDay * DAY * 1000).toISOString().slice(0,10)
  const rows = usable ? report.rows : []
  const index = new Map()
  rows.forEach((r,i) => index.set(r.code, index.has(r.code) ? -1 : i))
  const unique = c => index.has(c) && index.get(c) >= 0
  const dayStart = (originDay * DAY - IST_OFFSET) * 1000
  const seen = new Set()
  for (const l of legs) {
    const [number,a,b,start,end,dwell,mask,,key] = l
    if (!(mask & (1 << weekday(originDay))) || end <= start) continue
    const scheduled = end - start
    const km = lengths.get(key)
    const segment = {a,b,key,start,end,scheduled,km,scheduledAvg:averageKmh(km,scheduled)}
    segments.push(segment)
    if (!usable || report.number !== number || report.diverted) continue
    // Match whole dated scheduled events. A different timetable cannot silently
    // supply a reported interval or an excess halt for this service.
    const matches = (time,sec) => Number.isFinite(time) && Math.abs(time - dayStart - 1000*sec) < 60000
    const left = unique(a) && rows[index.get(a)]
    const right = unique(b) && rows[index.get(b)]
    if (right && dwell > 0 && !seen.has(b) && l[12] !== 'pass' && right.stops &&
        right.arrObserved && right.depObserved && right.dep >= right.arr &&
        matches(right.schArr,end) && matches(right.schDep,end+dwell)) {
      const actual = (right.dep-right.arr)/1000
      halts.push({code:b,scheduled:dwell,actual,excess:Math.max(0,actual-dwell),at:right.dep})
      seen.add(b)
    }
    if (!left || !right || index.get(a) >= index.get(b)) continue
    // Only pass points may be skipped. Never bridge a missing stop.
    if (rows.slice(index.get(a)+1,index.get(b)).some(r => r.stops !== false || !r.code)) continue
    const dep = left.depObserved ? left.dep : !left.stops && left.arrObserved ? left.arr : null
    const arr = right.arrObserved ? right.arr : !right.stops && right.depObserved ? right.dep : null
    if (!Number.isFinite(dep) || !Number.isFinite(arr) || arr <= dep ||
        !matches(left.schDep ?? (!left.stops ? left.schArr : null),start) ||
        !matches(right.schArr ?? (!right.stops ? right.schDep : null),end)) continue
    const actual = (arr-dep)/1000
    segment.actual = actual
    segment.dep = dep
    segment.at = arr
    segment.avg = averageKmh(km,actual)
    segment.gain = scheduled - actual
    segment.entryDelay = (dep-dayStart)/1000-start
    segment.exitDelay = (arr-dayStart)/1000-end
    segment.recovery = Math.max(0,segment.entryDelay)-Math.max(0,segment.exitDelay)
  }
  segments.sort((a,b) => a.start-b.start)
  const latest = segments.filter(s=>s.at).sort((a,b)=>b.at-a.at)[0]
  return {segments,latest,halt:halts.sort((a,b)=>b.at-a.at)[0]}
}
