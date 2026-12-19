// Station view: every passenger-carrying train at one station on one reporting day (00:00–24:00 IST),
// scheduled against actual, time lost at the station, and — where a platform chart is loaded on this PC —
// the planned platform and trains whose actual stay overlapped on the same planned platform.
import { categoryGroup, direction } from './yesterday.js?v=y3'
import { chartEntry, weekday } from './pf-chart.js?v=p1'

const fin = Number.isFinite
const inDay = t => fin(t) && t >= 0 && t < 1440

// Division halts that appear in a day's records, most trains first.
export function divisionStations(report) {
  const n = new Map()
  for (const r of report?.runs || []) for (const s of r.stops || []) if (s[1]) n.set(s[0], (n.get(s[0]) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([code, trains]) => ({ code, trains }))
}

export function stationRows(report, code) {
  const rows = [], seen = new Set()
  for (const r of report?.runs || []) {
    if (r.status === 'cancelled') continue
    const i = (r.stops || []).findIndex(s => s[0] === code)
    if (i < 0) continue
    const s = r.stops[i], [, , schArr, schDep, actArr, actDep, arrDelay, depDelay] = s
    const sch = fin(schDep) ? schDep : schArr
    if (!inDay(sch)) continue
    const key = r.n + '|' + sch
    if (seen.has(key)) continue
    seen.add(key)
    const starts = !fin(schArr) || i === 0, ends = !fin(schDep) || i === r.stops.length - 1
    rows.push({ n: r.n, name: r.name, cat: r.cat, group: categoryGroup(r.cat), start: r.start, dir: direction(r.n, r.stops),
      from: r.stops[0][0], to: r.stops.at(-1)[0], starts, ends,
      schArr: starts ? null : schArr, schDep: ends ? null : schDep, actArr: starts ? null : actArr, actDep: ends ? null : actDep,
      arrDelay: starts ? null : (fin(arrDelay) ? arrDelay : null), depDelay: ends ? null : (fin(depDelay) ? depDelay : null),
      lost: !starts && !ends && fin(arrDelay) && fin(depDelay) ? depDelay - arrDelay : null, sch })
  }
  return rows.sort((a, b) => a.sch - b.sch || a.n.localeCompare(b.n))
}

export function stationSummary(rows) {
  const arr = rows.filter(r => fin(r.arrDelay)), dep = rows.filter(r => fin(r.depDelay)), lost = rows.filter(r => fin(r.lost))
  return {
    trains: rows.length,
    arrivals: { right: arr.filter(r => r.arrDelay <= 0).length, valid: arr.length },
    departures: { right: dep.filter(r => r.depDelay <= 0).length, valid: dep.length },
    starts: { right: rows.filter(r => r.starts && fin(r.depDelay) && r.depDelay <= 0).length, valid: rows.filter(r => r.starts && fin(r.depDelay)).length },
    lostMinutes: lost.reduce((a, r) => a + Math.max(0, r.lost), 0),
    madeMinutes: lost.reduce((a, r) => a + Math.max(0, -r.lost), 0),
    losing5: lost.filter(r => r.lost >= 5).length,
    meanDepDelay: dep.length ? dep.reduce((a, r) => a + r.depDelay, 0) / dep.length : null
  }
}

// Planned platform from the chart for the day of the week of `date`.
export function withPlatforms(rows, chart, date) {
  if (!chart) return rows
  const day = weekday(date)
  return rows.map(r => {
    const e = chartEntry(chart, r.n, day)
    return e ? { ...r, pf: e.pf, pfArr: e.arr, pfDep: e.dep, pfOtherDay: !!e.otherDay } : { ...r, pf: null }
  })
}

// Actual time on the platform: arrival to departure; a train with only one reported time gets 2 minutes.
export function occupancy(r) {
  const a = fin(r.actArr) ? r.actArr : fin(r.actDep) ? r.actDep - 2 : null
  const d = fin(r.actDep) ? r.actDep : fin(r.actArr) ? r.actArr + 2 : null
  return a == null ? null : [a, Math.max(d, a + 1)]
}

// Pairs of trains planned on the same platform whose actual stays overlapped (one must have used another line).
export function platformClashes(rows) {
  const by = new Map()
  for (const r of rows) {
    const o = r.pf && occupancy(r)
    if (o) (by.get(r.pf) || by.set(r.pf, []).get(r.pf)).push({ r, o })
  }
  const out = []
  for (const [pf, list] of by) {
    list.sort((x, y) => x.o[0] - y.o[0])
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length && list[j].o[0] < list[i].o[1]; j++)
        out.push({ pf, a: list[i].r, b: list[j].r, from: list[j].o[0], minutes: Math.min(list[i].o[1], list[j].o[1]) - list[j].o[0] })
  }
  return out.sort((x, y) => x.from - y.from)
}
