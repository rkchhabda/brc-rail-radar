import { DAY, IST_OFFSET, istParts, hms, activeRuns, measure, along, stationBoard, weekday, legState, durationMatch, performanceSummary, checkedDistances, performanceFor, averageKmh } from './sim.js?v=super1'
import { reportKey, PROVIDER, hubs, delayHistory, stationLookup, boardReading, isoDate, classifyDelay } from './live.js?v=super1'
import { LiveDataManager, boardRT, nextCheck, ScheduleChanges, localReports, movementTemplate, movementCSV } from './live-manager.js?v=csv15'
import { MAIN_SECTIONS, MONITORING_GROUPS, routeInfo, itinerary, lineType, runningInfo, classes, trainClass } from './network-config.js?v=lines1'
import { entries as yesterdayEntries, table as yesterdayTable, trainsIn as yesterdayTrains, punctualityEntries, punctuality, punctualityTrains, MAX_GAP } from './yesterday.js?v=y3'
import { context as lossContext, boardLoss, boardTable, boardTrains, netIndex } from './board-loss.js?v=b1'
import { buildDailyReport, buildDailyReportCSV, BAND_LABEL, SHIFTS, shiftReport } from './daily-report.js?v=d2'
import { trainHistory } from './trend.js?v=t1'
import { StationFeeds, refreshAll, REFRESH_STEPS, MIN_INTERVAL_MS, interchangeRows } from './live-monitor.js?v=lm3'
import { DelayTrail } from './delay-trail.js?v=d1'
import { eventsToReport } from './live-day.js?v=ld1'
import { allowanceIndex, delayAhead } from './allowances.js?v=al1'
import { nltState, daySummary, nltPoints, allowanceBetween } from './nlt.js?v=nlt3'
import { NtesLive, POLL_MS, BACKEND_CYCLE_MS, apiBase, fetchTrains, fetchDayLog, delayedRuns, delayedState } from './ntes-live.js?v=n6'
import { readChartFile, loadCharts, saveCharts, clearCharts } from './pf-chart.js?v=p1'
import { stationRows, stationSummary, withPlatforms, platformClashes, divisionStations, occupancy } from './station.js?v=s1'

const $ = id => document.getElementById(id)
const NS = 'http://www.w3.org/2000/svg'
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.append(e); return e }
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const fmtDate = ms => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(ms)
const fmtTime = ms => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(ms)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MAJOR = new Set(['ST', 'BH', 'BRC', 'ANND', 'ADI', 'GDA', 'ND', 'AKV', 'KIM', 'MYG', 'PRTN', 'CPN', 'DHG', 'SNSI', 'ET', 'CTD', 'DBO', 'BJU', 'BVC', 'ARPR', 'CBY', 'KTNA', 'TDRD', 'EKNR', 'DGFJ', 'PIO', 'GER', 'MDSA', 'VTL'])
const colorOf = category => classes[trainClass({category})][0]
const VIEW = new URLSearchParams(location.search)
const WALL = VIEW.get('view') === 'wall', SAVER = VIEW.has('saver')
const STATIC = document.documentElement.dataset.site === 'static'
const LABEL = WALL ? 1.3 : 1 // larger train numbers on wall / screen-saver displays
const FIT = WALL ? 0.72 : 0.8 // share of the screen used by the network when fitted
if (WALL) document.body.classList.add('wall')

// ---------------------------------------------------------------- state
let data, legs = [], visible = [], measures = {}, project, mode = 'geo'
let zoom = 1, dx = 0, dy = 0, W = 1000, H = 700
let paused = false, rate = 1, live = true, base = Date.now(), epoch = performance.now()
let selTrain = '', selStation = '', lastFrame = 0, lastInfo = 0, runs = new Map()
const markers = new Map(), pins = new Map()
const liveReports = new Map() // provider + number + origin date + timetable variant
const selectedDays = new Map()
let selectionRevision = 0
const variantFor = n => runs.get(n)?.leg[13] ?? ''
const keyFor = (n, day) => reportKey(n, day, PROVIDER, variantFor(n))
let infoHold = false
const liveManager = new LiveDataManager()
// NTES delays from our own backend. Public site only: the Windows program makes no unasked connections.
const NTES_API = STATIC ? apiBase(location.search) : null
const ntes = new NtesLive()
// WTT 2026 Engineering Allowance / Traffic Recovery minutes per train and station (allowances.js).
let allowances = new Map()
fetch('allowances.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(p => { if (p) allowances = allowanceIndex(p) }).catch(() => {})
const ntesPoll = { at: 0, running: false }
const liveMode = () => live && $('movement-mode').value === 'live'
const defaultMovement = () => NTES_API ? 'live' : 'scheduled'
const ntesShift = n => ntes.shift(n, Date.now())
const isForecast = event => event?.event === 'running' || event?.event === 'expected'
const nearText = event => (event.event === 'expected' ? 'Due ' : 'Near ') + event.code
const simNow = () => live ? Date.now() : base + (paused ? 0 : (performance.now() - epoch) * rate)
const setSim = ms => { base = ms; epoch = performance.now(); live = false }

function runInfo(leg,day=runs.get(leg[0])?.originDay){
  const entry=live && day!=null && liveReports.get(reportKey(leg[0],day,PROVIDER,leg[13]))
  return runningInfo(leg,entry?.report)
}
const directionOfLeg=leg=>runInfo(leg).direction
const lineLabel=info=>info.line+' line'+(info.atCode?' · last report '+info.atCode:'')

// ---------------------------------------------------------------- geometry
// For monitoring, true scale matters less than room: the division is tall and narrow, the screen is wide,
// so the map is stretched east–west to fill the map area (at most 2.6×). Distances shown come from
// track km, not from the drawing.
let stretch = 1
function wantedStretch() {
  const codes = Object.keys(data?.stations || {})
  if (!codes.length || !H) return 1
  const lons = codes.map(c => data.stations[c][0]), lats = codes.map(c => data.stations[c][1])
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2, k = Math.cos(lat0 * Math.PI / 180) * 100
  const aspect = ((Math.max(...lons) - Math.min(...lons)) * k) / Math.max(1, (Math.max(...lats) - Math.min(...lats)) * 100)
  return Math.round(Math.min(2.6, Math.max(1, (mapWidth() / H) / aspect * 0.92)) * 20) / 20
}
function geoProjection() {
  const codes = Object.keys(data.stations)
  const lons = codes.map(c => data.stations[c][0]), lats = codes.map(c => data.stations[c][1])
  const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2, lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  const k = Math.cos(lat0 * Math.PI / 180) * 100
  stretch = wantedStretch()
  return ([lon, lat]) => [(lon - lon0) * k * stretch, -(lat - lat0) * 100]
}
// After a size change: redraw if the stretch should change, otherwise just re-fit.
function reflow() {
  if (mode === 'geo' && data && Math.abs(wantedStretch() - stretch) >= 0.05) { fitted = false; drawStatic() }
  else fit()
}

let cachedLayout
function schematicLayout() {
  if (cachedLayout) return cachedLayout
  const geo = geoProjection()
  const codes = Object.keys(data.stations)
  const pos = Object.fromEntries(codes.map(c => [c, geo(data.stations[c])]))
  const anchors = Object.fromEntries(codes.map(c => [c, pos[c].map(v => v * 5)]))
  for (const c of codes) pos[c] = [...anchors[c]]
  const adj = new Map(codes.map(c => [c, new Set()]))
  for (const key of Object.keys(data.paths)) {
    const route=itinerary(...key.split('-')).filter(c=>adj.has(c))
    for(let i=1;i<route.length;i++){
      adj.get(route[i-1]).add(route[i])
      adj.get(route[i]).add(route[i-1])
    }
  }
  const edges = []
  const seen = new Set()
  for (const [a, bs] of adj) for (const b of bs) {
    const k = [a, b].sort().join('|')
    if (!seen.has(k)) { seen.add(k); edges.push([a, b]) }
  }
  // Force-directed topology layout.  Initial positions come from real geography,
  // so the final diagram retains the west/south/east orientation of the network.
  for (let iter = 0; iter < 220; iter++) {
    const disp = Object.fromEntries(codes.map(c => [c, [0, 0]]))
    for (const a of codes) for (const b of codes) {
      if (a === b) continue
      const dx = pos[a][0] - pos[b][0], dy = pos[a][1] - pos[b][1]
      const d2 = dx * dx + dy * dy + 1
      const d = Math.sqrt(d2)
      const force = 9000 / d2
      disp[a][0] += dx / d * force; disp[a][1] += dy / d * force
    }
    for (const [a, b] of edges) {
      const dx = pos[b][0] - pos[a][0], dy = pos[b][1] - pos[a][1]
      const d = Math.sqrt(dx * dx + dy * dy) + 1
      const force = (d - 38) * 0.08 / d
      disp[a][0] += dx * force; disp[a][1] += dy * force
      disp[b][0] -= dx * force; disp[b][1] -= dy * force
    }
    for (const c of codes) {
      // Limit each step and tether hubs to prevent numerical overflow.
      const [x,y] = disp[c]
      disp[c][0] = x + (anchors[c][0] - pos[c][0]) * .25
      disp[c][1] = y + (anchors[c][1] - pos[c][1]) * .25
      const factor = Math.min(.32, (1 - iter / 220) * 8 / Math.max(1, Math.hypot(...disp[c])))
      pos[c][0] += disp[c][0] * factor
      pos[c][1] += disp[c][1] * factor
    }
  }
  const xs = codes.map(c => pos[c][0]), ys = codes.map(c => pos[c][1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const sx = x1 === x0 ? 1 : 920 / (x1 - x0), sy = y1 === y0 ? 1 : 560 / (y1 - y0)
  for (const c of codes) pos[c] = [(pos[c][0] - (x0 + x1) / 2) * sx, (pos[c][1] - (y0 + y1) / 2) * sy]
  cachedLayout = pos
  return pos
}

function buildGeometry() {
  measures = {}
  const geo = geoProjection()
  if (mode === 'geo') {
    project = geo
    for (const [k, pts] of Object.entries(data.paths)) measures[k] = measure(pts.map(geo))
  } else {
    const pos = schematicLayout()
    project = null
    for (const k of Object.keys(data.paths)) {
      const [a, b] = k.split('-')
      if (!pos[a] || !pos[b]) continue
      const codes=itinerary(a,b).filter(c=>pos[c])
      const m=measures[k]=measure(codes.map(c=>pos[c]))
      m.codes=codes
      m.types=codes.slice(1).map((c,i)=>lineType(['',codes[i],c]))
    }
    measures.__pos = pos
  }
}
const stationXY = c => mode === 'geo' ? project(data.stations[c]) : measures.__pos[c]
const toScreen = ([x, y]) => [x * zoom + dx, y * zoom + dy]

// ---------------------------------------------------------------- drawing
// Monitoring membership only. Never create a path between absent stops.
// A public service can skip any number of intermediate stations.
const matchesGroup=(id,leg)=>routeInfo(leg).groups.includes(id)
function filterLegs() {
  const sec = $('section').value, fb = $('fallback').checked
  const category = $('category')?.value || ''
  const direction = $('direction')?.value || ''
  const punctuality = $('punctuality')?.value || ''
  visible = legs.filter(l => {
    if (!fb && l[7] !== 0) return false
    if (!measures[l[8]] || !data.stations[l[1]] || !data.stations[l[2]] || l[4] <= l[3]) return false
    if (category && trainClass(data.trains[l[0]]) !== category) return false
    if (direction && lineType(l)!=='Mixed' && routeInfo(l).direction !== direction) return false
    if (!sec) return true
    if (sec === '__main_lines') return MAIN_SECTIONS.includes(l[9])
    if (sec === '__branch_lines') return l[9] === 'Branch lines'
    if (sec.startsWith('group-')) return matchesGroup(sec, l)
    return l[9] === sec
  })
}

function drawStatic() {
  performanceCache.clear()
  buildGeometry(); filterLegs()
  for (const id of ['land', 'rails', 'tracks', 'highlight', 'pins', 'traffic']) $(id).replaceChildren()
  markers.clear(); pins.clear()
  if (mode === 'geo') {
    for (const ring of data.basemap.land) el('path', { d: 'M' + ring.map(p => project(p).map(v => v.toFixed(1)).join(',')).join('L') + 'Z' }, $('land'))
    const d = data.basemap.rails.map(l => 'M' + l.map(p => project(p).map(v => v.toFixed(1)).join(',')).join('L')).join('')
    el('path', { d }, $('rails'))
  }
  const keys = new Set(visible.map(l => l[8]))
  const drawn=new Set(), via=new Set()
  for (const k of keys) {
    const m = measures[k]
    if (mode === 'schematic') {
      m.codes.forEach(c=>via.add(c))
      for(let i=0;i<m.types.length;i++){
        const edge=m.codes.slice(i,i+2).sort().join('-')
        if(drawn.has(edge)) continue
        drawn.add(edge)
        const p=m.pts[i], q=m.pts[i+1], len=Math.hypot(q[0]-p[0],q[1]-p[1])||1
        const nx=-(q[1]-p[1])/len*4, ny=(q[0]-p[0])/len*4
        for(const side of m.types[i]==='Double'?[1,-1]:[0]){
          el('path',{class:side?'lane':'single','data-edge':edge,'data-line':m.types[i],
            d:`M${p[0]+nx*side},${p[1]+ny*side}L${q[0]+nx*side},${q[1]+ny*side}`},$('tracks'))
        }
      }
    } else el('path', { d: 'M' + m.pts.map(p => p.map(v => v.toFixed(1)).join(',')).join('L') }, $('tracks'))
  }
  const codes = new Set([...via,...visible.flatMap(l => [l[1], l[2]])])
  for (const c of codes) {
    const g = el('g', { class: MAJOR.has(c) ? 'major' : 'minor', 'data-code': c }, $('pins'))
    el('circle', { r: MAJOR.has(c) ? 6 : 4 }, g)
    const t = el('text', { x: 8, y: -7 }, g); t.textContent = MAJOR.has(c) ? c : c
    el('title', {}, g).textContent = `${data.stations[c][2]} (${c})`
    g.addEventListener('click', e => { e.stopPropagation(); pickStation(c) })
    pins.set(c, g)
  }
  $('note').textContent = mode === 'geo'
    ? `${codes.size} stations · ${keys.size} mapped links · positions interpolated between scheduled timing points only`
    : `Double line · UP/DOWN by route   |   Single line · even UP, odd DOWN   |   Scheduled positions are estimated`
  if (!codes.size) $('note').textContent = 'No matching routes. Clear filters or choose All Sections.'
  if (!fitted) fit()
  else place()
  highlight()
}
let fitted = false
// Lateness as +hh:mm (RT when on time, − when early), e.g. 415 → +06:55, 8 → +00:08.
function lateHM(min) {
  if (!Number.isFinite(min)) return '—'
  const m = Math.round(min)
  if (m === 0) return 'RT'
  const a = Math.abs(m)
  return (m > 0 ? '+' : '−') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0')
}
let perfOpen = false
document.addEventListener('toggle', e => { if (e.target.matches?.('#info details.perf')) perfOpen = e.target.open }, true)
function mapWidth() {
  return Math.max(120, W - 20)
}
function fit() {
  const pts = [...pins.keys()].map(stationXY).filter(Boolean)
  if (!pts.length) { place(); return }
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const space = mapWidth()
  zoom = Math.min(space / Math.max(1, x1 - x0), H / Math.max(1, y1 - y0)) * FIT
  dx = space / 2 - (x0 + x1) / 2 * zoom; dy = H / 2 - (y0 + y1) / 2 * zoom
  fitted = true; place()
}
function place() {
  $('world').setAttribute('transform', `translate(${dx} ${dy}) scale(${zoom})`)
  $('map').classList.toggle('zoomed', zoom > fitZoom() * 2.2)
  for (const [c, g] of pins) {
    const p = stationXY(c)
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      const [x, y] = toScreen(p)
      if (Number.isFinite(x) && Number.isFinite(y)) g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
    }
  }
  drawReported()
  frame(true)
}
const fitZoom = () => { const pts = [...pins.keys()].map(stationXY).filter(Boolean); if (!pts.length) return 1; const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return Math.min(mapWidth() / Math.max(1, Math.max(...xs) - Math.min(...xs)), H / Math.max(1, Math.max(...ys) - Math.min(...ys))) * FIT }

function highlight() {
  $('highlight').replaceChildren()
  for (const [c, g] of pins) g.classList.toggle('sel', c === selStation)
  if (!selTrain) return
  for (const k of new Set(visible.filter(l => l[0] === selTrain).map(l => l[8]))) {
    const m = measures[k]; if (!m) continue
    el('path', { d: 'M' + m.pts.map(p => p.map(v => v.toFixed(1)).join(',')).join('L') }, $('highlight'))
  }
}

// ---------------------------------------------------------------- animation
function marker(n, leg) {
  const g = el('g', { 'data-number': n }, $('traffic'))
  g.leader = el('line', {'pointer-events':'none'}, $('traffic'))
  $('traffic').prepend(g.leader)
  el('path', { class: 'arrow', d: 'M-5,-4.5 L7,0 L-5,4.5 Z' }, g)
  const lab = el('g', { class: 'lab' }, g)
  const cat = data.trains[n]?.category
  el('rect', { x: -30, y: -12, width: 60, height: 24, rx: 6, fill: colorOf(cat) }, lab)
  const t = el('text', { 'text-anchor': 'middle', y: 6 }, lab); t.textContent = n
  el('title', {}, g).textContent = `${n} ${data.trains[n]?.name || ''}`
  g.addEventListener('click', e => { e.stopPropagation(); pickTrain(n) })
  markers.set(n, g)
  return g
}

function frame(force) {
  const ms = simNow(), { day, tod } = istParts(ms)
  runs = liveMode() ? delayedRuns(visible, ms, ntesShift) : activeRuns(visible, day, tod)
  const filter = $('punctuality').value
  const movement = $('movement-mode').value
  for (const [n,r] of runs) {
    if($('direction').value && directionOfLeg(r.leg)!==$('direction').value){runs.delete(n);continue}
    const status = reportStatus(n)
    if (status === 'cancelled' || (filter && filter !== status)) runs.delete(n)
  }
  const step=28*LABEL, available=mapWidth()-8
  const lanes=Array.from({length:Math.max(1,Math.floor((H-110)/step))},
    (_,i)=>({y:64+i*step,gaps:[[4,available+4]]}))
  const items = []
  for (const [n, r] of runs) {
    const m = measures[r.leg[8]]
    if (!m) continue
    const reversed = [r.leg[1], r.leg[2]].sort()[0] !== r.leg[1]
    let fraction=r.f, p = along(m, fraction, reversed)
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.angle)) continue
    if (movement === 'reported') continue
    if (movement === 'report-assisted') {
      const report = currentReport(n)
      const delay = report?.latest?.delay
      if (kept(report) && Number.isFinite(delay)) {
        // Only move within the same leg when the observed departure matches.
        const event = report.latest
        if (event.code === r.leg[1] && event.event === 'departed' && ms >= event.at) {
          const f = Math.min(1, (ms - event.at) / (1000 * (r.leg[4] - r.leg[3])))
          fraction=f; p = along(m, f, reversed)
        }
      }
    }
    let [x, y] = toScreen([p.x, p.y])
    if (mode === 'schematic') {
      const target=(reversed?1-fraction:fraction)*m.len
      const end=m.cum.findIndex(d=>d>target)
      const index=end<0?m.types.length-1:end-1
      const off=m.types[index]==='Double'?4*zoom:0
      x += Math.cos(p.angle + Math.PI / 2) * off; y += Math.sin(p.angle + Math.PI / 2) * off
    }
    items.push({ n, r, x, y, angle: p.angle })
  }
  // Prefer free space beside a station or train over covering its marker.
  const obstacles=items.map(({x,y})=>({x,y,r:10}))
  for(const c of pins.keys()){
    if(!MAJOR.has(c)) continue
    const [x,y]=toScreen(stationXY(c))
    obstacles.push({x:x+22,y:y-9,r:33})
  }
  for(const lane of lanes) lane.near=obstacles.filter(p=>Math.abs(p.y-lane.y)<12*LABEL+12)
  items.sort((a, b) => a.y - b.y || a.x - b.x)
  for (const it of items) {
    let g = markers.get(it.n) || marker(it.n, it.r.leg)
    g.setAttribute('transform', `translate(${it.x.toFixed(1)} ${it.y.toFixed(1)})`)
    const arrow = g.children[0]
    arrow.setAttribute('transform', `rotate(${(it.angle * 180 / Math.PI).toFixed(1)})`)
    arrow.style.display = it.r.halted ? 'none' : ''
    const rect = g.children[1].children[0]
    const labelText = g.children[1].children[1]
    const labelMode = $('label-mode')?.value || 'delay'
    const report = currentReport(it.n)
    const status = reportStatus(it.n)
    const delay = report?.latest?.delay
    const delayText = status === 'no-report' ? '--' : status === 'cancelled' ? 'CAN' : Number.isFinite(delay) ? lateHM(delay) : '--'
    const event = report?.old && report.provider !== 'ntes' ? null : report?.latest
    const row = event && report.rows.find(r => r.code === event.code && (r.arr === event.at || r.dep === event.at))
    const planned = event?.event === 'departed' ? row?.schDep : row?.schArr
    const exp = event?.event === 'expected' && (report.rows.findLast(r => r.code === event.code) || report.rows.at(-1))
    const timing = exp ? event.code + ' TT ' + fmtTime(exp.schArr ?? exp.schDep).slice(0,5) + ' EXP ~' + fmtTime(exp.arr ?? exp.dep).slice(0,5)
      : event ? ((report.old ? 'last ' : '') + event.code + ' TT ' + (planned ? fmtTime(planned).slice(0,5) : '—') + ' ACT ' + fmtTime(event.at).slice(0,5)) : 'No report'
    const extra = ''
    const title = it.n + ' · ' + timing + ' · ' + delayText
    const label = (labelMode === 'compact' ? it.n : labelMode === 'timing' ? title : it.n + ' ' + delayText) + extra
    if (labelText.textContent !== label) {
      labelText.textContent = label
      const width = Math.max(60, labelText.getComputedTextLength() + 14)
      rect.setAttribute('width', width)
      rect.setAttribute('x', -width / 2)
    }
    // Measure each label and reserve a free span on the nearest usable row.
    // The arrow stays at its projected position even when the label moves.
    const w=Number(rect.getAttribute('width'))*LABEL
    let ox=0, oy=-24*LABEL, best=Infinity, choice
    if(it.x>=0 && it.x<=available+8 && it.y>=0 && it.y<=H){
      for(const lane of lanes){
        const delta=lane.y-it.y
        // Moving a label sideways is cheaper than up or down: spread along rows, not into a column.
        const cost=3*delta*delta+(Math.abs(delta)<19*LABEL?2500:0)
        if(cost>=best) continue
        for(const gap of lane.gaps){
          if(gap[1]-gap[0]<w) continue
          const clamp=x=>Math.min(gap[1]-w/2,Math.max(gap[0]+w/2,x))
          const options=[clamp(it.x)]
          for(const p of lane.near){
            if(Math.abs(options[0]-p.x)<w/2+p.r+1) options.push(clamp(p.x-p.r-w/2-2),clamp(p.x+p.r+w/2+2))
          }
          for(const x of options){
            let score=cost+(x-it.x)**2
            for(const p of lane.near) if(Math.abs(x-p.x)<w/2+p.r) score+=18000
            if(score<best){
              best=score
              choice={lane,gap,x}
              ox=x-it.x
              oy=delta
            }
          }
        }
      }
    }
    if(choice){
      const {lane,gap,x}=choice
      lane.gaps.splice(lane.gaps.indexOf(gap),1,
        ...[[gap[0],x-w/2-5],[x+w/2+5,gap[1]]].filter(([l,r])=>r-l>=60*LABEL))
    }
    const edge=Math.min(1,w/2/Math.abs(ox),12*LABEL/Math.abs(oy))
    g.leader.setAttribute('transform',g.getAttribute('transform'))
    g.leader.setAttribute('x2',ox*(1-edge))
    g.leader.setAttribute('y2',oy*(1-edge))
    g.children[1].setAttribute('transform',`translate(${ox} ${oy}) scale(${LABEL})`)
    const tip = g.querySelector('title')
    const description = title
    if (tip.textContent !== description) tip.textContent = description
    const colourMode = $('colour-mode')?.value || 'category'
    if (colourMode === 'punctuality') {
      const status = reportStatus(it.n)
      rect.setAttribute('fill', status === 'right' ? '#63d3bc' : status === 'late-10' ? '#ffd166' : status === 'late-30' ? '#ff922b' : status === 'late-31' ? '#ff6b6b' : '#7f8c8d')
    } else if (colourMode === 'direction') {
      rect.setAttribute('fill', ({UP:'#69db7c',DOWN:'#74c0fc'})[directionOfLeg(it.r.leg)] || '#9fb4c4')
    } else if (colourMode === 'availability') {
      const entry = report && { report }
      rect.setAttribute('fill', entry?.report?.cancelled ? '#adb5bd' : entry?.report?.old ? '#ff922b' : entry ? '#63d3bc' : '#7f8c8d')
    } else rect.setAttribute('fill', colorOf(data.trains[it.n]?.category))
    const nltS = nltAll().get(it.n)?.status
    g.setAttribute('class', [it.r.leg[7] ? 'fb' : 'wtt', it.r.halted ? 'halt' : '', it.n === selTrain ? 'sel' : '', kpiKeep && !kpiKeep.has(it.n) ? 'kpi-dim' : '',
      nltS === 'red' || nltS === 'amber' ? 'nlt-' + nltS : ''].join(' '))
    g.leader.classList.toggle('kpi-dim', !!kpiKeep && !kpiKeep.has(it.n))
    if (it.n === selTrain) $('traffic').append(g)
  }
  for (const [n, g] of markers) if (!runs.has(n) || movement === 'reported') { g.leader.remove(); g.remove(); markers.delete(n) }
  const wtt = [...runs.values()].filter(r => r.leg[7] === 0).length
  if ($('count')) $('count').textContent = `${runs.size} active scheduled trains`
  if ($('countsplit')) $('countsplit').textContent = `${wtt} public timetable · ${runs.size - wtt} public fallback`
  $('simtime').textContent = `${live ? 'Current' : paused ? 'Paused' : 'Replay ' + rate + '×'} · ${fmtDate(ms)} ${fmtTime(ms)} IST`
  const real = Date.now()
  $('date').textContent = fmtDate(real); $('clock').textContent = fmtTime(real)
  if (force || performance.now() - lastInfo > 1000) {
    lastInfo = performance.now()
    renderInfo()
    if ($('hub').open) drawBoard()
    if ($('perf').open) drawPerformance()
    if ($('supervisor').open) renderSupervisor()
    updateManagementAndDashboard()
    drawReported()
  }
}

function loop(t) {
  if (t - lastFrame > 33) { lastFrame = t; frame() }
  requestAnimationFrame(loop)
}

// ---------------------------------------------------------------- info panels
function occurrences(n) {
  // Each leg of the train placed on the calendar day nearest the simulated time.
  const ms = simNow(), { day, tod } = istParts(ms), now = day * DAY + tod
  const out = []
  for (const l of visible.filter(l => l[0] === n)) {
    let best = null
    for (let j = -1; j <= 3; j++) {
      const origin = day - j
      if (!(l[6] & (1 << weekday(origin)))) continue
      const abs = origin * DAY + l[3]
      if (!best || Math.abs(abs - now) < Math.abs(best.abs - now)) best = { abs, origin }
    }
    if (best && Math.abs(best.abs - now) < DAY * 0.75) out.push({ l, s: best.abs, e: best.abs + (l[4] - l[3]), origin: best.origin })
  }
  return out.sort((a, b) => a.s - b.s)
}

function trainTimeline(n) {
  const occ = occurrences(n), rows = []
  for (const o of occ) {
    const [, a, b, , , dwell, , src] = o.l
    const last = rows[rows.length - 1]
    if (last && last.code === a && (last.dep == null || Math.abs(last.dep - o.s) < 60)) last.dep = o.s
    else rows.push({ code: a, arr: null, dep: o.s, kind: rows.length ? 'pass/stop' : 'first', src })
    rows.push({ code: b, arr: o.e, dep: o.l[12] === 'pass' ? null : (dwell ? o.e + dwell : null), kind: o.l[12], src })
  }
  for (const r of rows) if (r.kind === 'pass/stop') r.kind = r.arr == null ? 'dep' : 'halt'
  return rows
}

let distances = new Map()
const performanceCache = new Map()
const speedText = value => value == null ? '—' : Math.round(value) + ' km/h'
function duration(seconds) {
  const s = Math.round(Math.abs(seconds))
  return Math.floor(s/60) + 'm' + (s%60 ? ' ' + s%60 + 's' : '')
}
function sectionMetrics(n) {
  const run = runs.get(n)
  const report = currentReport(n)
  const day = run?.originDay ?? suggestedRunDay(n).day
  const cached = performanceCache.get(n)
  if (cached && cached.day === day && cached.report === report && cached.old === report?.old &&
      cached.variant === run?.leg[13]) return cached.value
  const candidates = visible.filter(l => l[0] === n && (!run || l[13] === run.leg[13]))
  const value = performanceFor(candidates, distances, report, day)
  performanceCache.set(n,{day,report,old:report?.old,variant:run?.leg[13],value})
  return value
}
function speedLabel(n, run, mode) {
  if (!mode) return ''
  if (mode === 'scheduled') {
    const l = run.leg
    const v = averageKmh(distances.get(l[8]),l[4]-l[3])
    return ' · TT AVG ' + (v == null ? '—' : Math.round(v))
  }
  const last = sectionMetrics(n).latest
  return ' · AVG ' + (last?.avg == null || Date.now()-last.at > 1800000 ? '—' : Math.round(last.avg))
}
function performancePanel(n) {
  const report = currentReport(n)
  const {segments,latest,halt} = sectionMetrics(n)
  const run = runs.get(n)
  const target = segments.find(s => s.key === run?.leg[8] && s.start === run.leg[3])
  const s = latest || target || segments[0]
  const reason = !live ? 'Replay · timetable only' : report?.old ? 'Stale report' :
    report?.cancelled ? 'Cancelled' : report?.diverted ? 'Diverted' :
    !report ? 'Check a live report for observed averages.' : 'No complete matching interval.'
  const age = at => Math.max(0,Math.floor((Date.now()-at)/60000)) + ' min ago'
  const route = s ? esc(s.a) + ' → ' + esc(s.b) : 'No interval'
  const trend = (v,positive,negative) => v === 0 ? 'Unchanged' : duration(v) + ' ' + (v > 0 ? positive : negative)
  return `<div class="performance">
    <strong>${latest ? 'Last matched' : 'Scheduled'} · ${route}</strong>
    <div class="avg-pair"><span>TT AVG <b>${speedText(s?.scheduledAvg)}</b></span><span>Reported AVG <b>${speedText(latest?.avg)}</b></span></div>
    <small>${s?.km ? s.km.toFixed(1)+' km · mapped rail path' : 'Distance unverified'} · Current speed — no measured reading</small>
    ${latest ? `<div>Loko · ${istClock(s.dep)} → ${istClock(s.at)} IST · ${age(s.at)}</div>
      <div>TT ${duration(s.scheduled)} · Actual ${duration(s.actual)}</div>
      <div>Running time · ${trend(s.gain,'gained','lost')}</div>
      <div>Delay · ${trend(s.recovery,'recovered','added')}</div>` : `<div>${reason}</div>`}
    ${halt ? `<div>${esc(halt.code)} halt · TT ${duration(halt.scheduled)} · Actual ${duration(halt.actual)} · Excess ${duration(halt.excess)}</div>` : ''}
    ${s && !s.km ? '<small>No matching distance check.</small>' : s && (s.scheduledAvg == null || (latest && s.avg == null)) ? '<small>Speed outside validation range.</small>' : ''}
  </div>`
}

// Actual times for the panel from the public daily records (Yesterday mode, selected date).
function recordRun(n) {
  if (runMode !== 'yesterday' || !yesterdayReport) return null
  const list = (yesterdayReport.runs || []).filter(r => r.n === n && r.status !== 'cancelled')
  return list.find(r => r.stops.some(s => s[1] && [s[2], s[3]].some(t => Number.isFinite(t) && t >= 0 && t < 1440))) || list[0] || null
}
function recordTimingComparison(n, rec) {
  const clock = t => Number.isFinite(t) ? hhmm(t) : '—'
  const late = d => Number.isFinite(d) ? (d <= 0 ? (d === 0 ? 'RT' : d + 'm') : '+' + d + 'm') : '—'
  const counts = new Map()
  for (const s of rec.stops) counts.set(s[0], (counts.get(s[0]) || 0) + 1)
  const rows = rec.stops.filter(s => s[1] || data.stations[s[0]]).map(s => {
    const [code, , schArr, schDep, actArr, actDep, arrDelay, depDelay] = s
    return `<tr${s[1] ? '' : ' class="stale"'}><td>${esc(code)}</td><td>${clock(schArr)}</td><td>${clock(actArr)}</td><td>${late(Number.isFinite(actArr) ? arrDelay : null)}</td><td>${clock(schDep)}</td><td>${clock(actDep)}</td><td>${late(Number.isFinite(actDep) ? depDelay : null)}</td></tr>`
  })
  if (!rows.length) return '<p class="hint">No halts of this train in the daily records for this date.</p>'
  return `<table class="timing-table"><tr><th>Station</th><th>Sch Arr</th><th>Act Arr</th><th>Δ</th><th>Sch Dep</th><th>Act Dep</th><th>Δ</th></tr>${rows.join('')}</table>
    <p class="hint">Halts only, from the public daily records for ${esc(yesterdayReport.meta.date)} (run started ${esc(rec.start)}; ${esc(yesterdayReport.meta.attribution || 'NTES-derived')}). Times are IST; +1 is the next day. Grey rows are outside the division.</p>`
}
function ntesSummary(report) {
  if (report?.provider !== 'ntes') return ''
  const ev = report.latest, r = (ev && report.rows.findLast(x => x.code === ev.code)) || report.rows.at(-1), hm = ms => fmtTime(ms).slice(0, 5)
  const delay = report.delay == null ? '' : report.delay > 0 ? ` · ${report.delay} min late` : ' · right time'
  const what = report.cancelled ? 'cancelled' : ev.event === 'expected' ? `expected at ${r.code} ~${hm(r.arr ?? r.dep)}` : `${ev.event} ${r.code} ${hm(ev.at)}`
  return `<p class="hint">NTES: <b>${esc(what)}</b>${delay}${r.platform ? ' · platform ' + esc(r.platform) : ''} · updated ${hm(report.stamp)}${report.old ? (report.provider === 'ntes' ? ' · last report' : ' · <b>OLD</b>') : ''}</p>`
}
function trainTimingComparison(n) {
  const rec = recordRun(n)
  if (rec) return recordTimingComparison(n, rec)
  if (runMode === 'yesterday' && yesterdayReport) return '<p class="hint">This train is not in the daily records for the selected date.</p>'
  const scheduled = trainTimeline(n)
  const report = currentReport(n)
  if (live && selectedDays.has(n) && selectedDays.get(n) !== suggestedRunDay(n).day)
    return '<p>Different run date selected. See the dated report in the sidebar.</p>'
  const reportRows = report?.rows || []
  const est = estimateFrom(n, report)
  const estCodes = new Set(est ? est.rows.slice(est.from).map(r => r.code) : [])
  const formatEst = s => s == null ? '—' : '~' + hms(s).slice(0, 5)
  const estDiff = s => s == null ? '—' : '~' + lateHM(est.delayAt(s))
  const observed = new Map()
  for (const r of reportRows) observed.set(r.code, observed.has(r.code) ? null : r)
  const formatScheduled = ms => ms == null ? '—' : hms(ms).slice(0, 5)
  const formatActual = r => r == null ? '—' : fmtTime(r).slice(0, 5)
  const diff = (actual, scheduledMs) => {
    if (actual == null || scheduledMs == null) return '—'
    return lateHM(Math.round((actual - (scheduledMs - 19800) * 1000) / 60000))
  }
  const allow = allowances.get(n)
  const allowCell = code => { const a = allow?.get(code); return a ? `<td class="allow" title="WTT 2026: Engineering Allowance ${a.ea} min + Traffic Recovery ${a.tr} min on the run into ${esc(code)}${a.flag ? ' (partly not legible in the WTT; placed at the end of its section)' : ''}">${a.ea}+${a.tr}${a.flag ? '*' : ''}</td>` : '<td class="allow"></td>' }
  const rows = scheduled.filter((r, i, all) => i === 0 || all[i - 1].code !== r.code).map(r => {
    const actual = scheduled.filter(v => v.code === r.code).length === 1 ? observed.get(r.code) : null
    const arrActual = actual?.arrObserved ? actual.arr : undefined
    const depActual = actual?.depObserved ? actual.dep : undefined
    const stale = report?.old ? ' stale' : ''
    const latest = report?.latest?.code === r.code ? ' latest' : ''
    const ahead = est && estCodes.has(r.code)
    const run = runs.get(n), onLeg = run && (r.code === run.leg[1] || r.code === run.leg[2]) ? ' now' : ''
    const pass = r.kind === 'pass' ? ' pass' : ''
    const arrAct = arrActual !== undefined ? formatActual(arrActual) : '—'
    const arrExp = arrActual === undefined
      ? (actual?.arr != null ? '~' + formatActual(actual.arr) : ahead && r.arr != null ? formatEst(est.add(r.arr)) : '—')
      : '—'
    const arrDelta = arrActual !== undefined
      ? (r.arr == null && Number.isFinite(actual.delayArr) ? lateHM(actual.delayArr) : diff(arrActual, r.arr))
      : (actual?.arr != null && r.arr != null ? '~' + diff(actual.arr, r.arr) : ahead && r.arr != null ? estDiff(r.arr) : '—')
    const depAct = depActual !== undefined ? formatActual(depActual) : '—'
    const depExp = depActual === undefined
      ? (actual?.dep != null ? '~' + formatActual(actual.dep) : ahead && r.dep != null ? formatEst(est.add(r.dep)) : '—')
      : '—'
    const depDelta = depActual !== undefined
      ? (r.dep == null && Number.isFinite(actual.delayDep) ? lateHM(actual.delayDep) : diff(depActual, r.dep))
      : (actual?.dep != null && r.dep != null ? '~' + diff(actual.dep, r.dep) : ahead && r.dep != null ? estDiff(r.dep) : '—')
    return `<tr class="${stale}${latest}${onLeg}${pass}${ahead && arrActual === undefined && depActual === undefined ? ' est' : ''}"><td><a href="#station=${encodeURIComponent(r.code)}" data-st="${esc(r.code)}">${esc(r.code)}</a></td><td>${formatScheduled(r.arr)}</td><td>${arrAct}</td><td class="exp">${arrExp}</td><td>${arrDelta}</td><td>${formatScheduled(r.dep)}</td><td>${depAct}</td><td class="exp">${depExp}</td><td>${depDelta}</td>${allow ? allowCell(r.code) : ''}</tr>`
  })
  if (!rows.length) return '<p class="hint">No available station comparison.</p>'
  const hasMissingActual = report?.provider === 'ntes' && scheduled.some(r => {
    const actual = scheduled.filter(v => v.code === r.code).length === 1 ? observed.get(r.code) : null
    return !actual?.arrObserved && !actual?.depObserved
  })
  const ntesNote = hasMissingActual ? '<p class="hint">Act shows reported actuals only (NTES polls BRC, ANND, BH, GDA, PRTN, EKNR, ST, ADI). For intermediate halts not yet reported, click <b>Check live report</b> below.</p>' : ''
  return `${ntesSummary(report)}<table class="timing-table timing-wide"><tr><th>Stn</th><th>TT Arr</th><th>Act Arr</th><th>Exp Arr</th><th>Δ</th><th>TT Dep</th><th>Act Dep</th><th>Exp Dep</th><th>Δ</th>${allow ? '<th title="WTT 2026 Engineering Allowance + Traffic Recovery minutes (time a late train can make up)">EA+TR</th>' : ''}</tr>${rows.join('')}</table>${est ? `<p class="hint">Exp (~) = timetable time + running delay (${est.prev ? `${est.prev.delay >= 0 ? '+' : ''}${est.prev.delay} min at ${esc(est.prev.code)}, moving to ` : ''}${est.delay >= 0 ? '+' : ''}${est.delay} min${est.atNext ? ', near ' + esc(report.latest.code) + ', next timetabled halt ' + esc(est.rows[est.from].code) : (report.provider === 'ntes' ? ' at ' : ' near ') + esc(report.latest.code)}, ${esc(report.source || 'live report')} ${fmtTime(report.stamp).slice(0, 5)}). ${est.allow ? ' Less the WTT EA+TR time ahead.' : ''} Not an actual time.</p>` : ''}${ntesNote}${report ? '' : ntes.sync ? '<p class="hint">No NTES report for this train yet (not on the latest polled boards or day log). Click <b>Check live report</b> below for crowd-sourced Loko timings.</p>' : '<p class="hint">Actual times for today appear after <b>Check live report</b> below. Public records for completed runs arrive the next day: choose <b>Yesterday</b> and click the train to see them.</p>'}`
}

// ---------------------------------------------------------------- live reports (click only)
function suggestedRunDay(n) {
  // Run start date = local day at a station in view minus TrainRadar's day number there.
  const t = data.trains[n] || {}, r = runs.get(n), { day } = istParts(simNow())
  if (r) {
    if (r.leg[7] === 1) return { day: r.originDay, auto: 'public service origin date' }
    const local = r.originDay + Math.floor(r.leg[3] / DAY)
    const off = t.tr_days?.[r.leg[1]] ?? t.tr_days?.[r.leg[2]]
    return { day: local - (off ?? 0), auto: off !== undefined ? 'from TrainRadar day offset' : 'assumed same day (offset unknown)' }
  }
  const reported = live && ntes.runs.get(n)
  if (reported) return { day: reported.start, auto: 'run listed by NTES' }
  return { day, auto: 'today (train not running in view)' }
}
function liveEntry(n) {
  const suggested = suggestedRunDay(n)
  const manual = selectedDays.get(n)
  const day = manual ?? suggested.day
  const key = keyFor(n, day)
  if (!liveReports.has(key)) {
    liveReports.set(key, { key, day, auto: manual == null ? suggested.auto : 'set manually', status: 'idle' })
    if (liveReports.size > 60) liveReports.delete(liveReports.keys().next().value)
  }
  return liveReports.get(key)
}
const minutes = d => d === undefined ? '' : (d > 0 ? '+' : '') + Math.round(d) + ' min'
const istClock = ms => ms === undefined ? '' : fmtTime(ms)
function liveSection(n, rows) {
  if (!live) return '<p>Live reports paused during replay. Choose Current IST to check.</p>'
  const e = liveEntry(n), rep = e.report && ageReport(e.report)
  let body = ''
  if (e.status === 'loading') body = '<p class="hint">Checking…</p>'
  else if (e.status === 'error') body = `<p class="live-err">${esc(e.error)}</p>`
  else if (rep) {
    const inView = new Set(rows.map(r => r.code))
    const stops=rep.rows.map((r,i)=>inView.has(r.code)||data.stations[r.code]?i:-1).filter(i=>i>=0)
    const shown=stops.length?rep.rows.slice(stops[0],stops.at(-1)+1):[]
    const lat = rep.latest
    body = `<div class="live-box ${rep.old ? 'old' : ''}">
      <dl><dt>Last update</dt><dd>${istClock(rep.stamp)} IST · ${Math.round(rep.ageMin)} min ago${rep.old ? (rep.provider === 'ntes' ? ' · last report, kept until a newer one' : ' · <b>OLD REPORT</b>') : ''}${e.cached ? ' · cached' : ''}</dd>
      ${rep.cancelled ? '<dt>Status</dt><dd><b>Reported cancelled</b></dd>' : ''}
      <dt>Reported at</dt><dd>${esc(rep.current || '—')}${rep.current && data.stations[rep.current] ? ' · ' + esc(data.stations[rep.current][2]) : ''}${rep.eta ? ' (estimated)' : ''}</dd>
      ${lat ? `<dt>Latest event</dt><dd>${esc(lat.event)} ${esc(lat.code)} ${istClock(lat.at)}${lat.delay !== undefined ? ' · ' + (lat.delay ? minutes(lat.delay) + ' late' : 'on time') : ''}</dd>` : '<dt>Latest event</dt><dd>none reported yet</dd>'}
      <dt>Run</dt><dd>${esc(rep.source || '')} → ${esc(rep.destination || '')} · started ${esc(rep.date)}</dd></dl>
      ${shown.length ? `<table><tr><th>Station</th><th>Sch</th><th>Reported</th><th>Delay</th></tr>${shown.map(r => {
        const obs = r.depObserved ? r.dep : r.arrObserved ? r.arr : undefined
        const sch = r.depObserved ? r.schDep : r.arrObserved ? r.schArr : (r.schDep ?? r.schArr)
        const est = obs === undefined ? (r.dep ?? r.arr) : undefined
        return `<tr class="${r.code === rep.current ? 'now' : ''}"><td>${esc(r.code)}${r.stops?'':' · pass'}</td><td>${istClock(sch).slice(0, 5)}</td><td>${obs !== undefined ? '✓ ' + istClock(obs).slice(0, 5) : est !== undefined ? '<i>est ' + istClock(est).slice(0, 5) + '</i>' : ''}</td><td>${obs !== undefined ? minutes(r.depObserved ? r.delayDep : r.delayArr) : ''}</td></tr>`
      }).join('')}</table>` : '<p class="hint">The report has no stations within this map.</p>'}</div>`
  }
  return `<h3>Live report <span class="tag fb">unofficial</span></h3>
    <div class="live-ctl"><button data-live="check">${rep ? 'Check again' : 'Check live report'}</button>
    <span>Run start <button data-live-day="-1" aria-label="Previous day">◀</button> <b>${esc(isoDate(e.day))}</b> <button data-live-day="1" aria-label="Next day">▶</button></span></div>
    <p class="hint">${esc(e.auto)}. One request per click to Loko (Where Is My Train). Reported times are crowd-sourced, not official, and do not move the scheduled markers.</p>${body}`
}
async function checkLive(n) {
  const e = liveEntry(n)
  e.status = 'loading'; e.error = null; renderInfo()
  try {
    const day = e.day
    const revision = selectionRevision
    const entry = await liveManager.request(n, day, variantFor(n))
    if (revision !== selectionRevision || n !== selTrain || !live || liveEntry(n) !== e) {
      if (e.status === 'loading') e.status = e.report ? 'ok' : 'idle'
      return
    }
    if (entry.unavailable) throw new Error(entry.reason)
    e.report = entry.report; e.cached = entry.cached; e.status = 'ok'
  } catch (err) {
    e.status = 'error'; e.report = null
    e.error = err?.name === 'TimeoutError' ? 'Live service did not respond in 12 s' : err?.name === 'TypeError' ? 'Live service unreachable (network)' : (err?.message || 'No report')
  }
  frame(true)
}
function drawReported() {
  const layer = $('reported'); layer.replaceChildren()
  if (!live || ['scheduled', 'live'].includes($('movement-mode').value)) return
  for (const n of runs.keys()) {
    const rep = currentReport(n), code = rep?.latest?.code || rep?.current
    if (!rep || !code || rep.cancelled || rep.old || !rep.latest || rep.latest.event === 'expected') continue
    const p = data.stations[code] && stationXY(code)
    if (!p || !pins.has(code)) continue
    const [x, y] = toScreen(p)
    const g = el('g', { class: 'rep' + (rep.old ? ' old' : ''), transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` }, layer)
    g.addEventListener('click', () => pickTrain(n))
    el('path', { d: 'M0,-9 L9,0 L0,9 L-9,0 Z' }, g)
    if ($('colour-mode').value==='category') g.querySelector('path').style.fill=colorOf(data.trains[n]?.category)
    const t = el('text', { x: 12, y: 18 }, g)
    t.textContent = `${n} reported ${rep.latest ? rep.latest.event.slice(0, 3) + ' ' + istClock(rep.latest.at).slice(0, 5) : 'at ' + code}`
    el('title', {}, g).textContent = `Live report (unofficial), updated ${istClock(rep.stamp)} IST`
  }
}

function renderInfo() {
  if (infoHold) return
  const box = $('info')
  if (selTrain) {
    const n = selTrain, t = data.trains[n] || {}, r = runs.get(n)
    const { day, tod } = istParts(simNow()), now = day * DAY + tod
    let status = 'Not running at the simulated time'
    if (r) {
      const st = data.stations, due = s => (r.delay ? '~' : '') + hms(s + (r.delay || 0) * 60)
      status = r.halted ? `Halted at ${st[r.leg[2]][2]} (${r.leg[2]}) until ${due(r.leg[4] + r.leg[5])}`
        : `Running ${r.leg[1]} → ${r.leg[2]} · due ${r.leg[2]} ${due(r.leg[4])}`
    }
    const rows = trainTimeline(n)
    const srcs = new Set(visible.filter(l => l[0] === n).map(l => l[7]))
    const content = `<h2>${esc(n)}</h2><div>${esc(t.name || t.wtt_title || '')}</div>
      <p><span class="tag" style="background:${colorOf(t.category)};color:#08131b">${esc(t.category || 'Category n/a')}</span>
      ${srcs.has(0) ? '<span class="tag wtt">Public timetable</span>' : ''}${srcs.has(1) ? '<span class="tag fb">Public timetable fallback</span>' : ''}</p>
      <h3>Timing</h3>
      ${trainTimingComparison(n)}
      ${liveSection(n, rows)}
`
    if (box._content !== content) { box.innerHTML = content; box._content = content }
  } else if (selStation) {
    const c = selStation, s = data.stations[c]
    const { day, tod } = istParts(simNow())
    const board = stationBoard(visible, c, day, tod, 7200).slice(0, 40)
    const fac = (data.facilities[c] || [])
    const content = `<h2>${esc(s[2])}</h2><div>${esc(c)} · ${esc(s[4])}</div>
      <dl><dt>Coordinates</dt><dd>${s[1].toFixed(4)}, ${s[0].toFixed(4)} (TrainRadar / OSM)</dd><dt>Timetable references</dt><dd>${s[3] || 'not matched in timetable'}</dd></dl>
      ${Object.hasOwn(hubs,c)?'<button data-board>Arrival &amp; departure board</button>':''}<h3>Next 2 hours (scheduled)</h3>
      ${board.length ? `<table><tr><th>Time</th><th>Train</th><th></th><th>From/To</th></tr>${board.map(e => `<tr class="${e.type === 'pass' ? 'pass' : ''}">
      <td>${hms(e.abs)}</td><td><a href="#train=${encodeURIComponent(e.number)}" data-origin="${e.origin}" data-tr="${esc(e.number)}">${esc(e.number)}</a>${e.src ? ' <span class="tag fb">TR</span>' : ''}</td><td>${e.type === 'dep' ? 'Dep' : e.type === 'pass' ? 'Pass' : 'Arr' + (e.dwell ? ' +' + Math.round(e.dwell / 60) + 'm' : '')}</td><td>${esc(e.other)}</td></tr>`).join('')}</table>` : '<p class="hint">No scheduled events in the next two hours for the current filters.</p>'}
      ${fac.length ? `<h3>Public reference lines (unreviewed)</h3>${fac.map(f => `<p class="hint">p.${esc(f.page)} · ${esc(f.category)}: ${esc(f.text)}</p>`).join('')}` : ''}`
    if (box._content !== content) { box.innerHTML = content; box._content = content }
  }
}

// A board link may point outside the current map filters. Reveal the
// service before deriving its status from the filtered map.
function revealSelection(n,c){
  $('nav-message').textContent=''
  const {day,tod}=istParts(simNow())
  const active=n && activeRuns(legs.filter(l=>l[0]===n),day,tod).get(n)
  const hidden=n ? (active ? !visible.includes(active.leg) ||
    ($('direction').value && runInfo(active.leg,active.originDay).direction!==$('direction').value) ||
    !!$('punctuality').value && !runs.has(n) : !visible.some(l=>l[0]===n)) :
    !visible.some(l=>l[1]===c||l[2]===c)
  if(!hidden) return
  if(!$('section').value&&!$('direction').value&&!$('category').value&&!$('punctuality').value&&$('fallback').checked) return
  for(const id of ['section','direction','category','punctuality']) $(id).value=''
  $('fallback').checked=true
  fitted=false
  drawStatic()
  $('nav-message').textContent='Map filters cleared to show '+(n||c)+'.'
}
function followRecord(){
  const params=new URLSearchParams(location.hash.slice(1))
  const n=params.get('train'), c=params.get('station')
  if(n && legs.some(l=>l[0]===n)) pickTrain(n)
  else if(c && Object.hasOwn(data.stations,c)) pickStation(c)
  else if(n||c) $('nav-message').textContent='Record unavailable in this timetable.'
  else return false
  return true
}
function pickTrain(n) {
  revealSelection(n,null)
  if (selTrain !== n) selectionRevision++
  infoHold = false
  $('refresh-live').textContent = 'Check active train report'
  $('selected-sec').open = true
  selTrain = n; selStation = ''; $('trainq').value = n; $('stationq').value = ''
  highlight(); frame(true)
  if (!WALL && document.body.classList.contains('sidebar-collapsed')) toggleSidebar(false)
  $('info').scrollIntoView({block:'nearest'})
}
function pickStation(c) {
  selectionRevision++
  if (!data.stations[c]) return
  revealSelection(null,c)
  infoHold = false
  $('selected-sec').open = true
  selStation = c; selTrain = ''; $('stationq').value = c; $('trainq').value = ''
  highlight(); frame(true)
  if (!WALL && document.body.classList.contains('sidebar-collapsed')) toggleSidebar(false)
  $('info').scrollIntoView({block:'nearest'})
}

function toggleSidebar(force) {
  const collapsed = typeof force === 'boolean' ? force : !document.body.classList.contains('sidebar-collapsed')
  document.body.classList.toggle('sidebar-collapsed', collapsed)
  $('side-toggle').setAttribute('aria-expanded',String(!collapsed))
  $('side-toggle').setAttribute('aria-label', (collapsed ? 'Expand' : 'Collapse') + ' sidebar')
  localStorage.setItem('brc-sidebar-collapsed', collapsed ? '1' : '0')
  setTimeout(() => { const svg = $('map'); const r = svg.getBoundingClientRect(); W = r.width; H = r.height; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); reflow() }, 260)
}

function toggleDashboard(force) {
  if (!$('right-panel')) return   // the right panel moved into the left sidebar
  const collapsed = typeof force === 'boolean' ? force : !$('right-panel').classList.contains('collapsed')
  $('right-panel').classList.toggle('collapsed', collapsed)
  $('right-panel-toggle').textContent = collapsed ? '◂' : '▸'
  $('right-panel-toggle').setAttribute('aria-expanded',String(!collapsed))
  $('right-panel-toggle').setAttribute('aria-label', (collapsed ? 'Expand' : 'Collapse') + ' right panel')
  localStorage.setItem('brc-dashboard-collapsed', collapsed ? '1' : '0')
  setTimeout(() => { const svg = $('map'); const r = svg.getBoundingClientRect(); W = r.width; H = r.height; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); reflow() }, 260)
}

async function refreshVisibleReports() {
  const button = $('refresh-live')
  if (!live) { button.textContent = 'Choose Current IST first'; return }
  const numbers = [...runs.keys()]
  if (!numbers.length) { button.textContent = 'No active trains · Retry'; return }
  const n = numbers.includes(selTrain) ? selTrain : numbers.sort((a,b) =>
    (currentReport(a)?.stamp || 0) - (currentReport(b)?.stamp || 0))[0]
  selectedDays.delete(n)
  pickTrain(n)
  button.disabled = true
  button.textContent = 'Checking ' + n + '…'
  try { await checkLive(n) } finally {
    button.disabled = false
    button.textContent = selTrain !== n ? 'Check active train report' : liveEntry(n).report ? 'Refresh ' + n + ' report' : 'Retry ' + n + ' report'
  }
}

// ---------------------------------------------------------------- controls
function bindControls() {
  const svg = $('map')
  const resize = () => { const r = svg.getBoundingClientRect(); W = r.width; H = r.height; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); if (fitted) reflow() }
  new ResizeObserver(resize).observe(svg); resize()
  const scale = (f, cx = mapWidth() / 2, cy = H / 2) => { const nz = Math.max(fitZoom() * 0.5, Math.min(fitZoom() * 40, zoom * f)), k = nz / zoom; dx = cx - (cx - dx) * k; dy = cy - (cy - dy) * k; zoom = nz; place() }
  $('zin').onclick = () => scale(1.5); $('zout').onclick = () => scale(1 / 1.5); $('zfit').onclick = fit
  svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); scale(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top) }, { passive: false })
  let drag = null
  svg.addEventListener('pointerdown', e => { if (e.target.closest('#traffic g,#pins g,#reported g')) return; drag = [e.clientX, e.clientY]; svg.setPointerCapture(e.pointerId); svg.classList.add('drag') })
  svg.addEventListener('pointermove', e => { if (!drag) return; dx += e.clientX - drag[0]; dy += e.clientY - drag[1]; drag = [e.clientX, e.clientY]; place() })
  const end = () => { drag = null; svg.classList.remove('drag') }
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end)
  const movement = $('movement-mode')
  const changeMode = () => {
    if (movement.value === 'historical') {
      if (live) setSim(simNow())
      $('replay').focus()
    } else if (!live) $('live').click()
    frame(true)
  }
  if (NTES_API) {
    movement.add(new Option('Live (NTES delay)', 'live'), 0)
    movement.value = 'live'
  }
  movement.onchange = changeMode
  if ($('pause')) $('pause').onclick = () => { movement.value = 'historical'; setSim(simNow()); paused = !paused; $('pause').textContent = paused ? 'Resume' : 'Pause'; $('pause').classList.toggle('on', paused) }
  if ($('live')) $('live').onclick = () => { if (movement.value === 'historical') movement.value = defaultMovement(); $('refresh-live').textContent = 'Check active train report'; live = true; paused = false; rate = 1; $('speed').value = '1'; $('replay').value = ''; $('pause').textContent = 'Pause'; $('pause').classList.remove('on'); frame(true) }
  if ($('speed')) $('speed').onchange = () => { movement.value = 'historical'; setSim(simNow()); rate = Number($('speed').value) }
  if ($('replay')) $('replay').onchange = () => { if ($('replay').value) { movement.value = 'historical'; const v = $('replay').value; setSim(Date.parse((v.length === 16 ? v + ':00' : v) + '+05:30')) } }
  if ($('full')) $('full').onclick = toggleFull
  document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen' })
  if ($('mode')) $('mode').onchange = () => { mode = $('mode').value; fitted = false; drawStatic() }
  if ($('section')) $('section').onchange = () => { fitted = false; drawStatic(); setTimeout(fit, 50) }
  if ($('fallback')) $('fallback').onchange = () => drawStatic()
  for (const id of ['direction', 'category', 'punctuality', 'colour-mode']) {
    if ($(id)) $(id).onchange = () => { if (id === 'category' || id === 'direction' || id === 'punctuality') { fitted = false; drawStatic() } else if (id === 'colour-mode') legend() }
  }
  if ($('side-toggle')) $('side-toggle').onclick = () => toggleSidebar()
  if ($('right-panel-toggle')) $('right-panel-toggle').onclick = () => toggleDashboard()
  if ($('status-table')) $('status-table').addEventListener('click', e => {
    const sectionButton = e.target.closest('[data-section]')
    if (!sectionButton) return
    $('section').value = sectionButton.dataset.section
    $('punctuality').value = sectionButton.dataset.status || ''
    if (!sectionButton.dataset.section && !sectionButton.dataset.status) {
      $('direction').value = $('category').value = ''
      $('fallback').checked = true
    }
    fitted = false; drawStatic()
  })
  if ($('refresh-live')) $('refresh-live').onclick = () => refreshVisibleReports()
  const search = (id, choices, pick) => {
    const go = () => {
      $('nav-message').textContent=''
      const v = $(id).value.trim().toUpperCase(); if (!v) return
      const hit = choices.find(([k, name]) => k === v || (name || '').toUpperCase() === v)
      if (hit) pick(hit[0])
    }
    $(id).addEventListener('input', go)
    $(id).addEventListener('keydown', e => {
      if (e.key !== 'Enter') return
      const v = $(id).value.trim().toUpperCase(), hit = choices.find(([k, name]) => k.startsWith(v) || (name || '').toUpperCase().includes(v))
      if (v && hit) { e.preventDefault(); pick(hit[0]) }
      else if(v) $('nav-message').textContent='No match in this timetable.'
    })
  }
  const st = Object.entries(data.stations).map(([k, v]) => [k, v[2]])
  const tr = [...new Set(legs.map(l => l[0]))].sort().map(k => [k, data.trains[k]?.name || data.trains[k]?.wtt_title || ''])
  for (const [list, items] of [['stationlist', st], ['trainlist', tr]]) for (const [k, v] of items) { const o = document.createElement('option'); o.value = k; o.label = v; $(list).append(o) }
  search('stationq', st, pickStation); search('trainq', tr, pickTrain)
  document.addEventListener('keydown', e => {
    if ($('supervisor').open || $("hub").open || $("perf").open) return
    if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'Escape' && e.target.matches('input,select,textarea'))) return
    const key = e.key.toLowerCase()
    if (key === 'b') toggleSidebar()
    else if (key === 'd') toggleDashboard()
    else if (key === 'm') { $('mode').value = mode === 'geo' ? 'schematic' : 'geo'; $('mode').dispatchEvent(new Event('change')) }
    else if (key === 'r') fit()
    else if (key === 'f') $('full').click()
    else if (key === 'c') {
      const select = $('colour-mode'), values = ['category', 'punctuality', 'direction', 'availability']
      select.value = values[(values.indexOf(select.value) + 1) % values.length]
      legend()
    } else if (e.key === 'Escape') { $('nav-message').textContent=''; selectionRevision++; selTrain = selStation = ''; $('stationq').value = $('trainq').value = ''; $('info')._content = null; highlight(); $('info').innerHTML = '<p class="hint">Select a train or station on the map, or search above.</p>' }
  })
  const info = $('info')
  $('refresh-live').textContent = 'Check active train report'
  if (window.innerWidth <= 760 && localStorage.getItem('brc-dashboard-collapsed') === null) toggleDashboard(true)
  if (window.innerWidth <= 760 && localStorage.getItem('brc-sidebar-collapsed') === null) toggleSidebar(true)
  if (legs.every(l => l[7] === 1)) $('fallback').closest('label').hidden = true
  info.addEventListener('pointerdown', () => { infoHold = true })
  window.addEventListener('pointercancel',()=>{infoHold=false})
  window.addEventListener('pointerup', () => { setTimeout(() => { infoHold = false }, 0) })
  info.addEventListener('click', e => {
    const t = e.target.closest('button[data-board],a[data-st],a[data-tr],button[data-live],button[data-live-day]')
    if (!t || (t.matches('a') && (e.ctrlKey||e.metaKey||e.shiftKey||e.altKey))) return
    e.preventDefault()
    infoHold = false
    if (t.hasAttribute('data-board')) openBoard(selStation)
    else if (t.dataset.st) pickStation(t.dataset.st)
    else if (t.dataset.tr) { selectedDays.set(t.dataset.tr,+t.dataset.origin); pickTrain(t.dataset.tr) }
    else if (t.dataset.live && selTrain) checkLive(selTrain)
    else if (t.dataset.liveDay && selTrain) { selectionRevision++; selectedDays.set(selTrain, liveEntry(selTrain).day + Number(t.dataset.liveDay)); infoHold = false; renderInfo(); drawReported() }
  })
  setInterval(health, 2000)
}

async function health() {
  if (STATIC) {
    $('health').textContent = ntesText()
    $('health').className = NTES_API && ntesPoll.at && !ntesPoll.running && !ntes.fresh() ? 'stale' : ''
    const on = ntes.fresh()
    $('banner').querySelector('span').textContent = on ? 'LIVE NTES DELAYS' : 'PUBLIC TIMETABLE'
    $('banner').querySelector('b').textContent = on ? 'ESTIMATED POSITIONS' : 'REPORTS ON REQUEST'
    return
  }
  const stale = performance.now() - lastFrame > 5000 && !document.hidden
  try {
    const h = await (await fetch('/api/health', { cache: 'no-store' })).json()
    $('health').textContent = `${stale ? 'RENDER STALLED · ' : ''}Data ${h.snapshot_built?.slice(0, 16).replace('T', ' ') || 'n/a'}${h.source ? ' · ' + h.source : ''} · backend OK`
    $('health').className = stale ? 'stale' : ''
  } catch { $('health').textContent = 'Backend unreachable · showing last loaded schedule'; $('health').className = 'stale' }
}

function legend() {
  const mode = $('colour-mode')?.value || 'category'
  let items
  if (mode === 'punctuality') items = [['#63d3bc','Right / early'],['#ffd166','Late 1–10'],['#ff922b','Late >10–30'],['#ff6b6b','Late >30'],['#7f8c8d','No fresh report']]
  else if (mode === 'direction') items = [['#69db7c','UP'],['#74c0fc','DOWN'],['#9fb4c4','Unassigned']]
  else if (mode === 'availability') items = [['#63d3bc','Recently reported'],['#ff922b','Stale / estimated'],['#7f8c8d','Scheduled only'],['#adb5bd','Cancelled']]
  else items = Object.values(classes).filter((_,i)=>i<3 || Object.values(data.trains).some(t=>trainClass(t)==='unknown'))
  $('legend').innerHTML = items.map(([color,label]) => `<span><i style="background:${color}"></i>${esc(label)}</span>`).join('') +
    `<span><i class="fb"></i>TrainRadar fallback</span><span><i style="background:#555;border:2px solid #fff"></i>Halted</span><span>▶ direction of travel</span>`
}

// Legs beyond the GER boundary (towards Ahmedabad) are drawn for context but never counted.
const outsideLeg = l => { const o = data?.meta?.outside; return !!o && (o.includes(l[1]) || o.includes(l[2])) }
function activeTrainNumbers() {
  return new Set([...runs].filter(([, r]) => !outsideLeg(r.leg)).map(([n]) => n))
}

function ageReport(report) {
  report.ageMin = (Date.now() - report.stamp) / 60000
  report.old = report.ageMin > 30
  return report
}
// A report whose delay still stands: an NTES report until a newer one comes or the train leaves the Division;
// a Loko report read by hand for 30 min.
const kept = report => !!report && !(report.old && report.provider !== 'ntes')
// ---------------------------------------------------------------- live refresh (one press = six station feeds)
const stationFeeds = new StationFeeds()
const liveRefresh = { running: false, at: 0, step: 0, done: 0, mapTrains: null, problems: [] }
function liveRefreshText(now = Date.now()) {
  if (!live) return 'Replay · live off'
  if (liveRefresh.running) return liveRefresh.step ? `Live map read · station times ${liveRefresh.step - 1}/${REFRESH_STEPS - 1}…` : 'Reading live map…'
  if (!liveRefresh.at) return 'Not refreshed yet'
  const age = Math.round((now - liveRefresh.at) / 60000)
  return `Live ${fmtTime(liveRefresh.at).slice(0, 5)} (${age ? age + ' min ago' : 'just now'}) · ${liveRefresh.mapTrains ?? 0} trains on the division map · station times ${liveRefresh.done}/${REFRESH_STEPS - 1}` +
    (liveRefresh.problems.length ? ' · ' + liveRefresh.problems[0] : '')
}
function showLiveRefresh() {
  const now = Date.now(), wait = Math.ceil((liveRefresh.at + MIN_INTERVAL_MS - now) / 1000)
  for (const b of document.querySelectorAll('[data-live-refresh]')) {
    b.disabled = !live || liveRefresh.running || wait > 0 || !navigator.onLine
    b.textContent = liveRefresh.running ? 'Refreshing…' : wait > 0 ? `Refresh live (${wait}s)` : 'Refresh live'
    b.hidden = b.id === 'now-refresh' && runMode !== 'now'
  }
  for (const s of document.querySelectorAll('.live-refresh-state')) {
    s.textContent = liveRefreshText(now)
    s.hidden = s.id === 'now-refresh-state' && runMode !== 'now'
    s.classList.toggle('old', !!liveRefresh.at && now - liveRefresh.at > 15 * 60000)
  }
}
async function refreshLive() {
  if (!live || liveRefresh.running || Date.now() - liveRefresh.at < MIN_INTERVAL_MS) return
  liveRefresh.running = true; liveRefresh.step = 0; showLiveRefresh()
  try {
    const keep = (cur, next) => !!(data.stations[cur] || data.stations[next])
    const r = await refreshAll(stationFeeds, { keep, onProgress: i => {
      liveRefresh.step = i; showLiveRefresh()
      if (i === 1) { updateManagementAndDashboard(); renderSupervisor(); renderInfo(); frame(true) }
    } })
    liveRefresh.done = r.done; liveRefresh.mapTrains = r.mapTrains; liveRefresh.problems = r.problems
    if (r.problems.some(p => /busy|rate/i.test(p))) liveManager.backoffUntil = Date.now() + 60_000
  } finally {
    liveRefresh.running = false; liveRefresh.at = Date.now()
    showLiveRefresh(); recordTrail(); renderInterchange(); updateManagementAndDashboard(); renderSupervisor(); renderInfo(); frame(true)
  }
}
document.addEventListener('click', e => { if (e.target.closest('[data-live-refresh]')) refreshLive() })
setInterval(showLiveRefresh, 1000)

// Expected time = timetable time + running delay, at the station a train is near and the stations ahead.
// Times are IST seconds as in trainTimeline(); returns null where the station is not in the timetable.
// Row of a timeline time (arrival or departure), or -1.
const rowAt = (tl, s) => tl.findIndex(r => r.arr === s || r.dep === s)
function estimateFrom(n, report) {
  const ev = report?.latest, fromNtes = report?.provider === 'ntes'
  if (!ev || (ev.event !== 'running' && !fromNtes) || !Number.isFinite(ev.delay)) return null
  const tl = trainTimeline(n), allow = allowances.get(n)
  // Beyond the station the delay refers to, the WTT's EA/TR time ahead is made up first.
  const ahead = (anchor, d) => s => { const j = rowAt(tl, s); return j < 0 ? d : delayAhead(tl, allow, anchor, d, j) }
  if (fromNtes) { // the delay holds from the reported station on, or from the next one after a departure
    const at = tl.findIndex(r => r.code === ev.code)
    if (at < 0) return null
    let from = ev.event === 'departed' ? at + 1 : at, delayAt = ahead(at, ev.delay), prev = null
    if (from >= tl.length) return null
    // A board passed earlier today (day log): between it and the reported station the delay goes from
    // the one seen there to the one NTES gives now, so those halts are estimated too. Where NTES expects
    // time to be made up, it is made up where the WTT allows it; otherwise the change is spread evenly.
    const passed = report.rows.filter(r => r.code !== ev.code && (r.arrObserved || r.depObserved)).at(-1)
    const pi = passed ? tl.findIndex(r => r.code === passed.code) : -1
    const d0 = passed?.depObserved ? passed.delayDep : passed?.delayArr
    const s0 = pi >= 0 ? tl[pi].dep ?? tl[pi].arr : null, s1 = tl[at].arr ?? tl[at].dep
    if (pi >= 0 && pi < at && Number.isFinite(d0) && s0 != null && s1 != null && s1 > s0) {
      const after = delayAt, recover = allow && ev.delay <= d0
      delayAt = s => {
        const j = rowAt(tl, s)
        if (s <= s0) return d0
        if (j > at || s > s1) return after(s)
        if (j === at) return ev.delay
        return recover ? Math.max(ev.delay, delayAhead(tl, allow, pi, d0, j < 0 ? at : j)) : Math.round(d0 + (ev.delay - d0) * (s - s0) / (s1 - s0))
      }
      from = pi + 1; prev = { code: passed.code, delay: d0 }
    }
    return { from, at: ev.event === 'departed' ? at + 1 : at, atNext: false, delay: ev.delay, prev, allow, rows: tl, delayAt, add: s => s == null ? null : s + delayAt(s) * 60 }
  }
  let i = tl.findIndex(r => r.code === ev.code)
  const atNext = i < 0
  if (atNext && ev.next) i = tl.findIndex(r => r.code === ev.next)
  // Near a station not in the timetable: the first timetabled halt still ahead at the current delay.
  if (i < 0) { const now = simNow() / 1000 + 19800; i = tl.findIndex(r => (r.arr ?? r.dep) != null && (r.arr ?? r.dep) + ev.delay * 60 >= now) }
  if (i < 0) return null
  const delayAt = ahead(atNext ? i - 1 : i, ev.delay)
  return { from: i, at: i, atNext, delay: ev.delay, prev: null, allow, rows: tl, delayAt, add: s => s == null ? null : s + delayAt(s) * 60 }
}

// ---------------------------------------------------------------- NTES delays (our backend, public site only)
// The backend reads NTES every 2 min. Read it just after its next update is due, so new delays appear
// within ~15 s of reaching the backend, at about one request per 2 min per screen (its limit is 30/min
// per address, shared by an office). If the backend is late, try every 30 s.
function nextNtesRead(sync, now = Date.now()) {
  const due = sync + BACKEND_CYCLE_MS + 15_000
  return !sync || due <= now ? now + POLL_MS : Math.min(due, now + BACKEND_CYCLE_MS + 30_000)
}
function ntesText() {
  if (!NTES_API) return 'Public snapshot · live reports on request'
  if (!ntes.sync) return ntes.error ? 'NTES live data unavailable · timetable shown' : 'Loading NTES delays…'
  const at = fmtTime(ntes.sync).slice(0, 5)
  return ntes.fresh() ? `NTES ${at} · ${ntes.matched} trains${ntes.stale || ntes.error ? ' · update delayed' : ''}` : `NTES last read ${at} · too old, check times`
}
async function pollNtes() {
  if (!NTES_API || ntesPoll.running || document.hidden || Date.now() < (ntesPoll.next || 0)) return
  ntesPoll.running = true; ntesPoll.at = Date.now(); ntesPoll.next = Date.now() + POLL_MS
  try { ntes.add(await fetchTrains(NTES_API), data.trains); ntesPoll.next = nextNtesRead(ntes.sync) }
  catch (err) { ntes.error = err?.message || 'unavailable' } // keep the last delays; they age out by themselves
  // Stations each train has already passed today; same cycle, fetched independently so a transient
  // /api/trains error never drops already-logged actuals.
  try { ntes.addLog(await fetchDayLog(NTES_API), data.trains) } catch { /* keep the last log */ }
  finally { ntesPoll.running = false; recordTrail(); renderInterchange() }
  health(); frame(true)
}

// ---------------------------------------------------------------- NLT: the Division's own punctuality (nlt.js)
// Judged between the interchanges GDA, ST and GER from the NTES boards (live, today's runs only).
let nltCache = { at: 0, map: new Map() }
function nltFor(n) {
  if (!live || runMode !== 'now' || !NTES_API) return null
  const day = suggestedRunDay(n).day
  const visits = new Map(ntes.seen(n, day).map(v => [v.code, v]))
  const rep = currentReport(n)
  const current = kept(rep) && rep.latest && !rep.cancelled ? { code: rep.latest.code, delay: rep.latest.delay } : null
  return nltState({ rows: trainTimeline(n), visits, allow: allowances.get(n), current, outside: data?.meta?.outside || [], origin: data.trains[n]?.origin || null })
}
function nltAll() {
  const now = Date.now()
  if (now - nltCache.at < 5000) return nltCache.map
  const map = new Map()
  for (const [n, r] of runs) { if (outsideLeg(r.leg)) continue; const s = nltFor(n); if (s) map.set(n, s) }
  nltCache = { at: now, map }
  return map
}
// Trains that have left the Division (or reached their terminal inside) today, judged NLT or lost time
// from the day log: received at GDA/ST/GER (or right-time start) against handed over.
let nltDayCache = { at: 0, sum: null }
// The stations of one dated run in order, from the timetable (the variant with most legs that runs that day).
function serviceRows(n, origin) {
  const byVariant = new Map()
  for (const l of legs) if (l[0] === n && (l[6] & (1 << weekday(origin))))
    (byVariant.get(l[13]) || byVariant.set(l[13], []).get(l[13])).push(l)
  const pick = [...byVariant.values()].sort((a, b) => b.length - a.length)[0]
  if (!pick) return []
  pick.sort((a, b) => a[3] - b[3])
  const rows = [{ code: pick[0][1], arr: null }]
  for (const l of pick) if (rows.at(-1).code === l[1]) rows.push({ code: l[2], arr: l[4] }); else rows.push({ code: l[1], arr: l[3] }, { code: l[2], arr: l[4] })
  return rows
}
function nltToday() {
  const now = Date.now()
  if (nltDayCache.sum && nltDayCache.log === ntes.log && now - nltDayCache.at < 30_000) return nltDayCache.sum
  const from = (istParts(now).day * DAY - IST_OFFSET) * 1000
  const judged = [], inside = activeTrainNumbers()
  if (live && runMode === 'now' && NTES_API) {
    for (const [n, visitsAll] of ntes.log) {
      if (!data.trains[n]) continue
      for (const start of new Set(visitsAll.map(v => v.start))) {
        const visits = new Map(ntes.seen(n, start).map(v => [v.code, v])), rows = serviceRows(n, start)
        if (!rows.length) continue
        const state = nltState({ rows, visits, allow: allowances.get(n), current: null, final: !inside.has(n),
          outside: data?.meta?.outside || [], origin: data.trains[n]?.origin || null })
        const x = state && visits.get(state.exit.code)
        judged.push({ n, state, exitAt: x ? (state.exit.kind === 'end' ? x.actArr : x.actDep ?? x.actArr) : null })
      }
    }
  }
  nltDayCache = { at: now, log: ntes.log, sum: daySummary(judged, from), waiting: judged.filter(j => j.state?.status === 'waiting' && j.exitAt == null).length }
  return nltDayCache.sum
}
const NLT_TEXT = { red: 'Cannot be NLT', amber: 'Allowance nearly used', ok: 'On course', nlt: 'NLT', lost: 'Lost time', waiting: 'Not judged yet' }

// ---------------------------------------------------------------- KPI tiles: list and locate trains
const KPI_TITLE = { active: 'Active trains', up: 'UP trains', down: 'DOWN trains', unknown: 'Direction not set', right: 'Right time',
  'late-10': 'Late 1–10 min', 'late-30': 'Late 11–30 min', 'late-31': 'Late over 30 min', 'no-report': 'No report',
  nlt: 'NLT at risk (Division punctuality: not losing time between GDA, ST and GER)',
  'div-pct': 'Division punctuality today (NLT)', crossed: 'Trains that crossed the Division today', lost: 'Trains that lost punctuality in the Division today' }
let kpiOpen = null, kpiKeep = null   // trains of the open KPI tile; the map dims the rest
function kpiTrains(kind) {
  const out = []
  if (kind === 'div-pct' || kind === 'crossed' || kind === 'lost') {
    for (const j of nltToday().list) if (kind !== 'lost' || j.state.status === 'lost')
      out.push({ n: j.n, leg: runs.get(j.n)?.leg || null, day: j, delay: j.state.exitDelay })
    return kind === 'lost' ? out.sort((a, b) => b.day.state.lost - a.day.state.lost || a.n.localeCompare(b.n)) : out
  }
  if (kind === 'nlt') {
    for (const [n, s] of nltAll()) if (s.status === 'red' || s.status === 'amber') {
      const r = runs.get(n); if (r) out.push({ n, leg: r.leg, nlt: s, delay: s.delay, near: currentReport(n)?.latest?.code || null })
    }
    return out.sort((a, b) => (a.nlt.status === b.nlt.status ? 0 : a.nlt.status === 'red' ? -1 : 1) || a.nlt.inHand - b.nlt.inHand || a.n.localeCompare(b.n))
  }
  for (const [n, r] of runs) {
    if (outsideLeg(r.leg)) continue
    const status = reportStatus(n), dir = directionOfLeg(r.leg)
    const ok = kind === 'active' || (kind === 'up' && dir === 'UP') || (kind === 'down' && dir === 'DOWN') ||
      (kind === 'unknown' && dir !== 'UP' && dir !== 'DOWN') || kind === status
    if (!ok) continue
    const rep = currentReport(n), delay = rep?.latest?.delay
    out.push({ n, leg: r.leg, delay: Number.isFinite(delay) ? delay : null, near: rep?.latest?.code || null, src: rep?.source || '' })
  }
  return out.sort((a, b) => (b.delay ?? -1e9) - (a.delay ?? -1e9) || a.n.localeCompare(b.n))
}
function dimMarkers(keep) {
  kpiKeep = keep
  for (const [n, g] of markers) { const off = !!keep && !keep.has(n); g.classList.toggle('kpi-dim', off); g.leader?.classList.toggle('kpi-dim', off) }
}
function renderKpiPop() {
  const pop = $('kpi-pop')
  if (!kpiOpen) { pop.hidden = true; dimMarkers(null); document.querySelectorAll('.kpi.on').forEach(k => k.classList.remove('on')); return }
  const list = kpiTrains(kpiOpen)
  dimMarkers(new Set(list.map(x => x.n)))
  if (kpiOpen === 'div-pct' || kpiOpen === 'crossed' || kpiOpen === 'lost') {
    const d = nltToday()
    const rowsD = list.map(x => { const s = x.day.state
      return `<tr class="nlt-${s.status === 'lost' ? 'red' : 'ok'}"><td><button type="button" data-kpi-train="${esc(x.n)}">${esc(x.n)}</button></td>
      <td class="kp-name">${esc(data.trains[x.n]?.name || '')}</td>
      <td>${esc(s.entry.code)} ${s.entry.kind === 'origin' ? 'start' : lateHM(s.entryDelay)}</td>
      <td>${esc(s.exit.code)} ${lateHM(Math.max(0, s.exitDelay))}</td><td>${fmtTime(x.day.exitAt).slice(0, 5)}</td>
      <td><b>${s.lost > 0 ? '+' + s.lost : '0'}</b></td><td>${s.status === 'lost' ? 'Lost time' : 'NLT'}</td></tr>` }).join('')
    const htmlD = `<header><b>${esc(KPI_TITLE[kpiOpen])}</b> · ${list.length} trains · Division ${d.pct == null ? '—' : d.pct + '%'} (${d.nlt}/${d.crossed} NLT) <button type="button" data-kpi-close aria-label="Close">×</button></header>
      ${list.length ? `<table><thead><tr><th>Train</th><th>Name</th><th title="Delay when received from the neighbouring division, or right-time start">Received</th><th title="Delay when handed over (GDA, ST, GER) or at the terminal inside">Handed over</th><th>At</th><th title="Minutes lost in the Division">Lost</th><th></th></tr></thead><tbody>${rowsD}</tbody></table>` : '<p>No train has crossed the Division with times at both ends yet today.</p>'}
      <p class="hint">Since 00:00 IST, each train once, when it leaves the Division or reaches its terminal inside. NLT = handed over no later than received; a train starting inside must start right time. Trains without a time at their entry or exit are not counted.</p>`
    if (pop._html !== htmlD) { pop.innerHTML = htmlD; pop._html = htmlD }
    pop.hidden = false
    document.querySelectorAll('.kpi').forEach(k => k.classList.toggle('on', k.dataset.kpi === kpiOpen))
    return
  }
  if (kpiOpen === 'nlt') {
    const rowsN = list.map(x => { const s = x.nlt
      return `<tr class="nlt-${s.status}"><td><button type="button" data-kpi-train="${esc(x.n)}">${esc(x.n)}</button></td>
      <td class="kp-name">${esc(data.trains[x.n]?.name || '')}</td>
      <td>${esc(s.entry.code)} ${s.entry.kind === 'origin' ? 'start' : lateHM(s.entryDelay)}</td><td>${x.near ? esc(x.near) + ' ' : ''}${lateHM(s.delay)}</td>
      <td>${s.ahead} of ${s.total}</td><td>${esc(s.exit.code)} ~${lateHM(s.projected)}</td><td><b>${s.inHand < 0 ? s.inHand : '+' + s.inHand}</b></td><td>${esc(NLT_TEXT[s.status])}</td></tr>` }).join('')
    const htmlN = `<header><b>${esc(KPI_TITLE.nlt)}</b> · ${list.length} trains <button type="button" data-kpi-close aria-label="Close">×</button></header>
      ${list.length ? `<table><thead><tr><th>Train</th><th>Name</th><th title="Delay when received from the neighbouring division">Received</th><th>Now</th><th title="WTT EA+TR minutes still ahead, of the run's total">Allowance left</th><th title="Best possible delay at hand-over, using all allowance ahead">Hand-over</th><th title="Entry delay + allowance ahead − delay now, in minutes: below 0 the train cannot be NLT">In hand</th><th></th></tr></thead><tbody>${rowsN}</tbody></table>` : '<p>No train is at risk of losing time in the Division now.</p>'}
      <p class="hint">NLT = handed over no later than received (GDA, ST, GER). Amber: 75% of the run's EA+TR used. Red: late even if all allowance ahead is made up. Trains without a time at their entry point are not judged.</p>`
    if (pop._html !== htmlN) { pop.innerHTML = htmlN; pop._html = htmlN }
    pop.hidden = false
    document.querySelectorAll('.kpi').forEach(k => k.classList.toggle('on', k.dataset.kpi === kpiOpen))
    return
  }
  const rows = list.map(x => `<tr><td><button type="button" data-kpi-train="${esc(x.n)}">${esc(x.n)}</button></td>
    <td class="kp-name">${esc(data.trains[x.n]?.name || '')}</td><td>${esc(x.leg[1])} → ${esc(x.leg[2])}</td>
    <td>${x.near ? 'near ' + esc(x.near) : '—'}</td><td class="${x.delay > 30 ? 'late31' : x.delay > 10 ? 'late30' : x.delay > 0 ? 'late10' : ''}">${x.delay == null ? '—' : lateHM(x.delay)}</td></tr>`).join('')
  const html = `<header><b>${esc(KPI_TITLE[kpiOpen])}</b> · ${list.length} trains · shown on the map, others dimmed <button type="button" data-kpi-close aria-label="Close">×</button></header>
    ${list.length ? `<table><thead><tr><th>Train</th><th>Name</th><th>Leg</th><th>Position</th><th>Late</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No trains in this group now.</p>'}`
  if (pop._html !== html) { pop.innerHTML = html; pop._html = html }
  pop.hidden = false
  document.querySelectorAll('.kpi').forEach(k => k.classList.toggle('on', k.dataset.kpi === kpiOpen))
}
document.addEventListener('click', e => {
  const tile = e.target.closest('[data-kpi]')
  if (tile) { kpiOpen = kpiOpen === tile.dataset.kpi ? null : tile.dataset.kpi; renderKpiPop(); return }
  const t = e.target.closest('[data-kpi-train]')
  if (t) { pickTrain(t.dataset.kpiTrain); return }
  if (e.target.closest('[data-kpi-close]')) { kpiOpen = null; renderKpiPop() }
})
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-kpi]')) { e.preventDefault(); e.target.click() }
  if (e.key === 'Escape' && kpiOpen) { kpiOpen = null; renderKpiPop() }
})
setInterval(() => { if (kpiOpen) renderKpiPop() }, 5000)

// ---------------------------------------------------------------- expected at the interchange points
// Trains due from the next division at ST (Mumbai side), ADI (Ahmedabad side, entering at GER) and
// GDA (Ratlam side): Loko station feeds (Refresh live) and, at GDA, NTES "Expected" trains.
const INTERCHANGES = [
  { code: 'ST', side: 'from Mumbai side', origin: true },
  { code: 'ADI', side: 'from Ahmedabad side · enters at GER', origin: true },
  { code: 'GDA', side: 'from Ratlam side', origin: false }
]
const IC_HOURS = 6
let entryCache = null
// Trains that leave this station into the division but never reach it from inside: they come from outside.
function entering(n, code) {
  if (!entryCache) {
    if (!legs.length) return false
    entryCache = new Map()
    for (const l of legs) {
      const e = entryCache.get(l[0]) || entryCache.set(l[0], { starts: new Set(), ends: new Set() }).get(l[0])
      e.starts.add(l[1]); e.ends.add(l[2])
    }
  }
  const e = entryCache.get(n)
  return !!e && e.starts.has(code) && !e.ends.has(code)
}
function interchangeList(x, now = Date.now()) {
  if (!live) return []
  const best = new Map()
  const put = r => { const had = best.get(r.number); if (!had || r.stamp > had.stamp) best.set(r.number, r) }
  for (const r of interchangeRows(stationFeeds.records(x.code), { now, hours: IC_HOURS, origin: x.origin, keep: n => entering(n, x.code) })) put(r)
  for (const r of ntes.runs.values()) {
    if (r.code !== x.code || r.departed || r.status === 'Cancelled' || r.schArr == null || !entering(r.number, x.code)) continue
    if (now - r.stamp > 30 * 60_000) continue
    const at = r.arrived ? r.actArr : Number.isFinite(r.delay) ? r.schArr + r.delay * 60_000 : null
    if (at == null || (!r.arrived && (at < now - 15 * 60_000 || at > now + IC_HOURS * 3600_000))) continue
    put({ number: r.number, station: x.code, kind: 'arr', tt: r.schArr, at, state: r.arrived ? 'arrived' : 'expected',
      delay: r.delay ?? Math.round((at - r.schArr) / 60_000), platform: r.platform, cur: null, stamp: r.stamp, source: 'NTES' })
  }
  return [...best.values()].sort((a, b) => a.at - b.at)
}
function renderInterchange() {
  const box = $('interchange')
  if (!box) return
  if (!live || runMode !== 'now') { if (box.innerHTML) box.innerHTML = ''; return }
  const now = Date.now(), hm = t => fmtTime(t).slice(0, 5)
  const lateText = lateHM
  const parts = INTERCHANGES.map(x => {
    const rows = interchangeList(x, now)
    const body = rows.slice(0, 12).map(r => {
      const name = data.trains[r.number]?.name || ''
      const where = r.state === 'arrived' ? `at ${esc(x.code)}` + (r.platform ? ' · PF ' + esc(r.platform) : '') : r.cur ? 'near ' + esc(r.cur) : ''
      return `<tr class="${r.state}"><td><button type="button" data-ic-train="${esc(r.number)}" title="${esc(name)}">${esc(r.number)}</button></td>
        <td>${r.kind === 'dep' ? 'Dep ' : ''}${hm(r.tt)}</td><td>${r.state === 'arrived' ? 'Arr ' + hm(r.at) : '~' + hm(r.at)}</td>
        <td class="${r.delay > 10 ? 'late' : r.delay > 0 ? 'slight' : ''}">${lateText(r.delay)}</td><td class="ic-where">${where}</td></tr>`
    }).join('')
    return `<details class="ic" open><summary><b>${esc(x.code)}</b> <span>${esc(x.side)}</span> <em>${rows.length}</em></summary>
      ${rows.length ? `<table class="ic-table"><thead><tr><th>Train</th><th>TT</th><th>Expected</th><th>Late</th><th></th></tr></thead><tbody>${body}</tbody></table>${rows.length > 12 ? `<small>+${rows.length - 12} more in the next ${IC_HOURS} hours</small>` : ''}`
        : `<small>${ntes.fresh() ? `None expected in the next ${IC_HOURS} hours.` : 'Waiting for NTES data.'}</small>`}</details>`
  }).join('')
  const html = `${parts}<small class="hint">~ = expected (timetable + delay). Updated automatically from the NTES boards of ST, ADI and GDA.</small>`
  if (box._html !== html) { box.innerHTML = html; box._html = html }
}
setInterval(renderInterchange, 5000)
document.addEventListener('click', e => { const b = e.target.closest('[data-ic-train]'); if (b) pickTrain(b.dataset.icTrain) })

// ---------------------------------------------------------------- delay trail (Section performance)
const trail = new DelayTrail()
function recordTrail() {
  if (!live) return
  let added = 0
  for (const [n, r] of runs) {
    if (outsideLeg(r.leg)) continue
    const day = suggestedRunDay(n).day, rep = currentReport(n), ev = rep?.latest
    if (!ev || rep.old || rep.cancelled || ev.event === 'expected' || !Number.isFinite(ev.delay)) continue
    if (trail.note(n, day, { code: ev.code, at: Math.min(ev.at ?? rep.stamp, rep.stamp), delay: Math.round(ev.delay) })) added++
  }
  if (added) trail.save()
}
setInterval(recordTrail, 30_000)

// The newest report for a dated run from any source: its own Check, Loko feeds, NTES.
function reportFor(n, day, variant = '') {
  const own = live && (liveReports.get(reportKey(n, day, PROVIDER, variant))?.report || liveReports.get(reportKey(n, day, PROVIDER, ''))?.report)
  const fromFeed = feedReport(n, day)
  return own && (!fromFeed || own.stamp >= fromFeed.stamp) ? own : fromFeed || own || null
}

// Newest of: the train's own live report (Check), the station feeds (Refresh live) and NTES.
function feedReport(n, day) {
  if (!live) return null
  const loko = stationFeeds.report(n, day), own = ntes.report(n, day)
  const r = loko && (!own || loko.stamp >= own.stamp) ? loko : own
  return r ? ageReport(r) : null
}
function currentReport(n) {
  const day = suggestedRunDay(n).day
  const entry = liveReports.get(keyFor(n, day))
  const own = live && entry?.report && entry.day === day ? ageReport(entry.report) : null
  const fromFeed = feedReport(n, day)
  return own && (!fromFeed || own.stamp >= fromFeed.stamp) ? own : fromFeed || own
}
function reportStatus(number) {
  const report = currentReport(number)
  if (!report) return 'no-report'
  // A train's last NTES report (board, day log or NTES running status) stands until a newer one comes or the
  // train leaves the Division (it is then no longer active); it is counted in its delay band. A Loko
  // report a person read by hand still turns old after 30 min.
  if (report.provider !== 'ntes' && report.old) return 'no-report'
  if (report.cancelled) return 'cancelled'
  return classifyDelay(report)
}

function sectionTrainLegs(section) {
  if (section === '__division') return [...runs.values()].map(r => r.leg).filter(l => !outsideLeg(l))
  if (section === '__main_lines') return [...runs.values()].map(r => r.leg).filter(l => MAIN_SECTIONS.includes(l[9]))
  if (section === '__branch_lines') return [...runs.values()].map(r => r.leg).filter(l => l[9] === 'Branch lines')
  const group = MONITORING_GROUPS.find(g => g.id === section)
  if (group) return [...runs.values()].map(r => r.leg).filter(l => matchesGroup(section, l))
  return [...runs.values()].map(r => r.leg).filter(l => l[9] === section)
}

function updateManagementAndDashboard() {
  const active = activeTrainNumbers()
  const kpis=[...document.querySelectorAll('.kpi span')]
  const prior=kpis.map(el=>el.textContent)
  const counts = { right: 0, 'late-10': 0, 'late-30': 0, 'late-31': 0, 'no-report': 0, up: 0, down: 0, cancelled: 0 }
  for (const number of active) {
    const r = runs.get(number)
    if (!r) continue
    const status = reportStatus(number)
    if (counts[status] !== undefined) counts[status]++
    const direction = directionOfLeg(r.leg)
    if (direction === 'UP') counts.up++
    if (direction === 'DOWN') counts.down++
  }
  $('kpi-active').textContent = active.size
  $('kpi-up').textContent = counts.up
  $('kpi-down').textContent = counts.down
  $('kpi-unknown').textContent = active.size-counts.up-counts.down
  $('kpi-right').textContent = counts.right
  $('kpi-late10').textContent = counts['late-10']
  $('kpi-late30').textContent = counts['late-30']
  $('kpi-late31').textContent = counts['late-31']
  $('kpi-noreport').textContent = counts['no-report']
  if ($('kpi-nlt')) {
    const all = [...nltAll().values()], red = all.filter(s => s.status === 'red').length, amber = all.filter(s => s.status === 'amber').length
    $('kpi-nlt').textContent = live && runMode === 'now' && NTES_API ? red + amber : '–'
    $('kpi-nlt').parentElement.title = `NLT at risk: ${red} cannot be NLT, ${amber} with most of their EA+TR used. Judged between GDA, ST and GER.`
  }
  if ($('kpi-divpct')) {
    const on = live && runMode === 'now' && NTES_API, d = on ? nltToday() : null
    $('kpi-divpct').textContent = d?.pct == null ? '–' : d.pct + '%'
    $('kpi-crossed').textContent = on ? d.crossed : '–'
    $('kpi-lost').textContent = on ? d.lost : '–'
    $('kpi-divpct').parentElement.title = d ? `Division punctuality today: ${d.nlt} of ${d.crossed} trains that crossed the Division since 00:00 did not lose time (NLT).` : 'Live NTES data needed'
  }
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    kpis.forEach((el,i)=>{
      if(prior[i]!==el.textContent && prior[i]!=='–')
        el.parentElement.animate([{background:'#24565b'},{background:getComputedStyle(el.parentElement).backgroundColor}],{duration:650})
    })
  }

  if (runMode === 'yesterday') return renderYesterday()
  const rows=MONITORING_GROUPS.map(g=>({id:g.id,name:g.name,title:g.description}))
  const body = $('status-table').querySelector('tbody')
  const fragment = document.createDocumentFragment()
  const assigned = new Set()
  for (const row of rows) {
    const legsInSection = sectionTrainLegs(row.id)
    const numbers = new Set(legsInSection.map(l => l[0]))
    for (const n of numbers) assigned.add(n)
    const bucket = { right: 0, 'late-10': 0, 'late-30': 0, 'late-31': 0, 'no-report': 0 }
    for (const number of numbers) {
      const status = reportStatus(number)
      if (status === 'cancelled') continue
      if (bucket[status] !== undefined) bucket[status]++
      else bucket['no-report']++
    }
    const valid = bucket.right + bucket['late-10'] + bucket['late-30'] + bucket['late-31']
    const percent = valid ? ((bucket.right / valid) * 100).toFixed(1) + '%' : '—'
    const tr = document.createElement('tr')
    tr.innerHTML = `<td><button class="status-section" data-section="${esc(row.id)}" title="${esc(row.title)}">${esc(row.name)}</button></td>
      <td><button class="status-count" data-section="${esc(row.id)}" title="${esc(row.title)}">${numbers.size}</button></td>
      <td><button class="status-count right" data-section="${esc(row.id)}" data-status="right">${bucket.right}</button></td>
      <td><button class="status-count late10" data-section="${esc(row.id)}" data-status="late-10">${bucket['late-10']}</button></td>
      <td><button class="status-count late30" data-section="${esc(row.id)}" data-status="late-30">${bucket['late-30']}</button></td>
      <td><button class="status-count late31" data-section="${esc(row.id)}" data-status="late-31">${bucket['late-31']}</button></td>
      <td><button class="status-count grey" data-section="${esc(row.id)}" data-status="no-report">${bucket['no-report']}</button></td>`
    fragment.append(tr)
  }
  const divisionLegs = sectionTrainLegs('__division')
  const divisionNumbers = new Set(divisionLegs.map(l => l[0]))
  const divisionBucket = { right: 0, 'late-10': 0, 'late-30': 0, 'late-31': 0, 'no-report': 0 }
  for (const number of divisionNumbers) {
    const status = reportStatus(number)
    if (status === 'cancelled') continue
    if (divisionBucket[status] !== undefined) divisionBucket[status]++
    else divisionBucket['no-report']++
  }
  const valid = divisionBucket.right + divisionBucket['late-10'] + divisionBucket['late-30'] + divisionBucket['late-31']
  const tr = document.createElement('tr')
  tr.className = 'division-total'
  const totals = [['', 'TOTAL'], ['', divisionNumbers.size], ...Object.entries(divisionBucket)]
  tr.innerHTML = totals.map(([status,value]) =>
    `<td><button class="status-count" data-section="" data-status="${status}">${value}</button></td>`).join('')
  fragment.append(tr)
  const table = document.createElement('tbody')
  table.append(fragment)
  if (body.innerHTML !== table.innerHTML) body.replaceChildren(...table.children)
  $('unassigned').textContent = 'No board ' + (divisionNumbers.size - assigned.size)
  const lastStamp = Math.max(0, ...[...divisionNumbers].map(n => currentReport(n)?.stamp || 0))
  const stale = [...divisionNumbers].filter(n => currentReport(n)?.old).length
  $('coverage').textContent = `Reports ${valid}/${divisionNumbers.size} · stale ${stale} · multi-board ${divisionLegs.filter(l=>routeInfo(l).groups.length>1).length}`
  if ($('movement-mode').value === 'reported') $('note').textContent =
    'Last reported · ' + $('reported').childElementCount + ' mapped. Check a train report or select Scheduled.'
  else if ($('movement-mode').value === 'report-assisted') $('note').textContent =
    'Report assisted · matching departures only, otherwise scheduled. Diamonds show last reports.'
  else if (liveMode() && pins.size) $('note').textContent = ntes.fresh()
    ? `${pins.size} stations · positions estimated: timetable + NTES delay (${ntes.matched} trains) · others scheduled`
    : `${pins.size} stations · scheduled · ${ntesText()}`
  else if (pins.size) $('note').textContent = `${pins.size} stations · ${mode === 'geo' ? 'Geographical' : 'Double by route · Single even UP / odd DOWN'} · scheduled`
  $('right-percent').textContent = `RT% ${valid ? ((divisionBucket.right / valid) * 100).toFixed(1) + '%' : '—'}`
  if ($('last-report')) $('last-report').textContent = `Last update ${lastStamp ? fmtTime(lastStamp) : '—'} IST`
}

// ---------------------------------------------------------------- yesterday (public daily records)
// Actual running from pjay-in/indian-railways-delays (NTES-derived, CC BY 4.0), built daily by
// build_yesterday.py into actuals/<date>.json. Each train is banded at its last halt on a board.
let runMode = 'now', yesterdayIndex = null, yesterdayReport = null, yesterdayList = null, yesterdayPick = null
let exitDistances = null, punctualityList = null // exit-distances.json (track km, OSM via TrainRadar)
let boardDistances = null, lossList = null, lossNet = new Map() // board-distances.json, time lost by board
const fmtMin = v => Number.isFinite(v) ? (v > 0 ? '+' + v : String(v)) : '—'
async function loadYesterday(date) {
  try {
    if (!yesterdayIndex) {
      const res = await fetch('actuals/index.json', { cache: 'no-store' })
      if (!res.ok) throw Error('index ' + res.status)
      yesterdayIndex = (await res.json()).dates || []
      const sel = $('run-date')
      sel.replaceChildren(...[...yesterdayIndex].reverse().map(d =>
        new Option(fmtDate(Date.parse(d.date + 'T12:00:00+05:30')) + (d.provisional ? ' · provisional' : ''), d.date)))
      sel.hidden = !yesterdayIndex.length
    }
    date ||= yesterdayIndex.at(-1)?.date
    if (!date) throw Error('no dates')
    $('run-date').value = date
    yesterdayReport = null; yesterdayList = null; yesterdayPick = null; punctualityList = null; lossList = null; lossNet = new Map()
    updateManagementAndDashboard()
    if (!yesterdayIndex.some(d => d.date === date)) throw Error('date not in the records')
    const res = await fetch('actuals/' + date + '.json', { cache: 'no-store' })
    if (!res.ok) throw Error('report ' + res.status)
    const report = await res.json()
    if (report?.meta?.date !== date) throw Error('date mismatch')
    await ensureDistances()
    yesterdayReport = report
    yesterdayList = yesterdayEntries(report)
    punctualityList = punctualityEntries(report, exitDistances.failed ? {} : exitDistances)
    lossList = boardLoss(report, lossContext(boardDistances.failed ? {} : boardDistances, exitDistances.failed ? {} : exitDistances))
    lossNet = netIndex(lossList)
  } catch {
    yesterdayReport = { failed: true }
  }
  updateManagementAndDashboard()
}
async function ensureDistances() {
  if (!exitDistances) {
    try {
      const dr = await fetch('exit-distances.json', { cache: 'no-store' })
      exitDistances = dr.ok ? await dr.json() : { failed: true }
    } catch { exitDistances = { failed: true } }
  }
  if (!boardDistances) {
    try {
      const br = await fetch('board-distances.json', { cache: 'no-store' })
      boardDistances = br.ok ? await br.json() : { failed: true }
    } catch { boardDistances = { failed: true } }
  }
}
function setRunMode(mode) {
  runMode = mode
  for (const b of document.querySelectorAll('#run-mode [data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  $('run-date').hidden = mode !== 'yesterday' || !yesterdayIndex?.length
  $('yesterday-list').hidden = mode !== 'yesterday'
  $('exit-lines').hidden = mode !== 'yesterday'
  $('board-loss').hidden = mode !== 'yesterday'
  $('report-open').hidden = mode !== 'yesterday'
  $('trend-open').hidden = mode !== 'yesterday'
  $('station-open').hidden = mode !== 'yesterday'
  if (mode === 'yesterday' && !yesterdayReport) loadYesterday()
  else updateManagementAndDashboard()
}
function renderYesterday() {
  const body = $('status-table').querySelector('tbody')
  const filters = { direction: $('direction').value, group: $('category').value }
  let html
  if (!yesterdayReport || yesterdayReport.failed || !yesterdayList) {
    const msg = yesterdayReport?.failed ? 'Daily records could not be loaded.' : 'Loading daily records…'
    html = `<tr><td colspan="7">${msg}</td></tr>`
    $('coverage').textContent = 'Yesterday –'; $('right-percent').textContent = 'RT% –'
    $('last-report').textContent = ''; $('unassigned').textContent = ''
    $('yesterday-list').replaceChildren()
    $('loss-table').querySelector('tbody').replaceChildren(); $('loss-note').textContent = ''
    $('exit-rt').textContent = 'Exit RT –'; $('exit-est').textContent = 'Estimated exits –'; $('start-rt').textContent = 'Right-time start –'; $('exit-unresolved').textContent = ''
  } else {
    const t = yesterdayTable(yesterdayList, filters)
    const cells = (id, c) => [['', c.total], ['right', c.right], ['late-10', c['late-10']], ['late-30', c['late-30']], ['late-31', c['late-31']], ['no-report', c['no-report']]]
      .map(([status, v]) => `<td><button class="status-count ${{right:'right','late-10':'late10','late-30':'late30','late-31':'late31','no-report':'grey'}[status] || ''}" data-yboard="${esc(id)}" data-ystatus="${status}">${v}</button></td>`).join('')
    html = t.boards.map(b => `<tr><td><button class="status-section" data-yboard="${esc(b.id)}" data-ystatus="" title="${esc(b.title)}">${esc(b.name)}</button></td>${cells(b.id, b)}</tr>`).join('') +
      `<tr class="division-total"><td><button class="status-count" data-yboard="" data-ystatus="" title="Each train once, at its last halt in the division">DIVISION</button></td>${cells('', t.division)}</tr>`
    const m = yesterdayReport.meta, d = t.division
    const valid = d.total - d['no-report']
    $('coverage').textContent = `${fmtDate(Date.parse(m.date + 'T12:00:00+05:30'))} · ${m.provisional ? 'provisional' : 'final'}`
    $('right-percent').textContent = `Division RT% ${valid ? (100 * d.right / valid).toFixed(1) + '%' : '—'} (${d.right}/${valid})`
    $('last-report').textContent = 'Actuals: pjay-in daily records (NTES-derived, CC BY 4.0)'
    $('unassigned').textContent = m.provisional ? 'Trains still running are added as later files arrive' : ''
    renderPunctuality(filters)
    renderBoardLoss(filters)
    renderYesterdayList(filters)
  }
  if (body.innerHTML !== html) body.innerHTML = html
}
const pct = (right, valid) => valid ? (100 * right / valid).toFixed(1) + '%' : '—'
const EXIT_BASIS = { measured: 'measured', estimated: 'estimated', 'no-report': 'no report', 'long-gap': `gap over ${MAX_GAP / 60} h`,
  unresolved: 'exit not resolved', incomplete: 'run incomplete' }
function renderPunctuality(filters) {
  const p = punctuality(punctualityList || [], filters), x = p.exit, s = p.start
  const noDist = exitDistances?.failed ? ' · exit distances not loaded, no estimates' : ''
  const ex = x.estimated
  $('exit-rt').textContent = x.withEstimates
    ? `Exit RT ${pct(x.right, x.valid)} (${x.right}/${x.valid}) · measured ${x.measured.right}/${x.measured.valid} · estimated ${ex.right}/${ex.valid} · not counted ${x.notCounted}${noDist}`
    : `Exit RT ${pct(x.right, x.valid)} (${x.right}/${x.valid}) · measured exits only · not counted ${x.notCounted}${noDist}`
  $('exit-est').hidden = x.withEstimates
  $('exit-est').textContent = `Estimated exits ${pct(ex.right, ex.valid)} (${ex.right}/${ex.valid}) · not in Exit RT`
  $('exit-est').title = 'Trains with no halt at the exit, estimated between the last halt inside and the first halt outside. ' +
    'Kept out of the headline because ESTIMATES_IN_HEADLINE is off in yesterday.js (see validate_exit_estimates.mjs). Click for the trains.'
  $('exit-rt').title = 'Each train once, where it leaves the division (ST, GER or GDA) or at its terminal inside. ' +
    'Measured: delay reported at the exit halt or terminal. ' + (x.withEstimates
      ? 'Estimated: no halt at the exit, interpolated between the last halt inside and the first halt outside by track-distance share, only across a scheduled gap of 3 h or less. Checked against trains that did halt there (18 Nov–18 Dec): median error 5 min at ST, 2 min at GER, 3 min at GDA. '
      : 'Estimated exits (no halt at the exit) are on the next line and not in this figure. ') +
    `Not counted: no report ${x.reasons['no-report']}, gap over 3 h ${x.reasons['long-gap']}, exit not resolved ${x.reasons.unresolved}, run incomplete ${x.reasons.incomplete}. Click for the trains.`
  $('exit-unresolved').textContent = x.unresolved.length ? 'Exit not resolved: ' + x.unresolved.map(([via, n]) => `${via} ${n}`).join(' · ') : ''
  $('exit-unresolved').title = 'Last halt inside → first halt outside, with no halt at ST, GER or GDA. Left out because no exit could be resolved: ' +
    'the first halt outside is not reached from ST, GER or GDA without re-entering the division (for example a branch line not yet in network-config.js), ' +
    'the last halt inside has no track distance, or the route would need more than 160 km/h on the schedule.'
  $('start-rt').textContent = `Right-time start ${pct(s.right, s.valid)} (${s.right}/${s.valid})${s.noReport ? ` · no report ${s.noReport}` : ''}`
  $('start-rt').title = 'Trains whose origin is inside the division: right time if they departed the origin 0 minutes late or less. Click for the trains.'
  for (const id of ['exit-rt', 'exit-est', 'start-rt']) $(id).setAttribute('aria-pressed', String(yesterdayPick?.list === $(id).dataset.ylist && (yesterdayPick?.kind || '') === pickKind($(id))))
}
// The headline exit line lists every exit except estimated ones when estimates are kept apart.
const pickKind = b => b.dataset.ykind || (b.id === 'exit-rt' && !$('exit-est').hidden ? '-estimated' : '')
function renderPunctualityList(filters) {
  const box = $('yesterday-list'), which = yesterdayPick.list
  const rows = punctualityTrains(punctualityList || [], which, { ...filters, kind: yesterdayPick.kind || '' })
  const head = document.createElement('p')
  head.className = 'y-head'
  head.textContent = `${which === 'exit' ? (yesterdayPick.kind === 'estimated' ? 'Estimated division exit' : 'Division exit') : 'Right-time start at origin'} · ${rows.length} train${rows.length === 1 ? '' : 's'}`
  const table = document.createElement('table')
  table.className = 'y-table'
  table.innerHTML = which === 'exit'
    ? '<thead><tr><th>Train</th><th>Dir</th><th title="Exit station, or last halt inside → first halt outside">Exit</th><th title="Delay at the exit in minutes">Delay</th><th>Basis</th></tr></thead>'
    : '<thead><tr><th>Train</th><th>Dir</th><th>Origin</th><th title="Departure delay at the origin in minutes">Delay</th><th>Basis</th></tr></thead>'
  const tb = document.createElement('tbody')
  for (const e of rows.slice(0, 60)) {
    const tr = document.createElement('tr')
    const cell = (text, cls, title) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; if (title) td.title = title; tr.append(td) }
    cell(e.n, 'y-' + e.group, e.name + ' · ' + e.cat)
    cell(e.direction === 'UNASSIGNED' ? '–' : e.direction === 'DOWN' ? 'DN' : 'UP')
    if (which === 'exit') {
      const where = e.at === 'terminal' ? `${e.exit} (terminal)` : e.at === 'pass' ? (e.exit ? `${e.exit} (via ${e.via})` : e.via) : (e.exit || e.lastIn)
      cell(where, '', e.at === 'pass' && e.exit ? `No halt at ${e.exit}: last halt inside → first halt outside` : '')
    } else cell(e.origin)
    cell(fmtMin(e.delay), Number.isFinite(e.delay) && e.delay > 0 ? 'y-lost' : Number.isFinite(e.delay) ? 'y-made' : '')
    cell(EXIT_BASIS[e.kind] || e.kind, e.kind === 'estimated' ? 'y-est' : e.kind === 'measured' ? '' : 'y-nc')
    tb.append(tr)
  }
  table.append(tb)
  const parts = [head, table]
  if (rows.length > 60) { const more = document.createElement('p'); more.className = 'y-head'; more.textContent = `Showing 60 of ${rows.length}, most delayed first.`; parts.push(more) }
  box.replaceChildren(...parts)
}
const f1 = v => Number.isFinite(v) ? v.toFixed(1) : '—'
const fNet = v => Number.isFinite(v) ? (v > 0.05 ? '+' : '') + v.toFixed(1) : '—'
function renderBoardLoss(filters) {
  const t = boardTable(lossList || [], filters)
  const row = (id, name, title, c, cls = '') => `<tr class="${cls}"><td><button data-yloss="${esc(id)}" title="${esc(title)}">${esc(name)}</button></td>` +
    `<td class="lost">${f1(c.lost)}</td><td class="made">${f1(c.made)}</td><td class="${c.net > 0.05 ? 'lost' : c.net < -0.05 ? 'made' : ''}">${fNet(c.net)}</td>` +
    `<td>${c.losing}</td><td>${c.estimatedShare === null ? '—' : Math.round(100 * c.estimatedShare) + '%'}</td><td>${c.boundary ? fNet(c.boundary) : '—'}</td></tr>`
  const html = t.boards.map(b => row(b.id, b.name, b.title + ' · ' + b.trains + ' trains', b)).join('') +
    row('', 'DIVISION', 'Each train once; includes minutes not attributed to a board', t.division, 'division-total')
  const body = $('loss-table').querySelector('tbody')
  if (body.innerHTML !== html) body.innerHTML = html
  const d = t.division
  $('loss-note').textContent = (d.notAttributedTrains ? `Not attributed: ${d.notAttributedTrains} train${d.notAttributedTrains === 1 ? '' : 's'}, ${fNet(d.notAttributed)} min (no known route or km) · ` : '') +
    (boardDistances?.failed ? 'Board distances not loaded: no km splits · ' : '') + 'Minutes are delay changes between reported halts; split between boards by track km.'
}
const LOSS_BASIS = { exact: 'exact', 'estimated split': 'estimated split', 'partly estimated split': 'partly est. split',
  'partly not attributed': 'partly not attributed', 'boundary estimate only': 'boundary only' }
function renderLossList(filters) {
  const box = $('yesterday-list'), board = yesterdayPick.loss
  const rows = boardTrains(lossList || [], board, filters)
  const head = document.createElement('p')
  head.className = 'y-head'
  head.textContent = `${board ? MONITORING_GROUPS.find(g => g.id === board)?.name : 'Division'} · time lost · ${rows.length} train${rows.length === 1 ? '' : 's'}`
  const table = document.createElement('table')
  table.className = 'y-table'
  table.innerHTML = '<thead><tr><th>Train</th><th>Dir</th><th title="Minutes lost in pieces on the board">Lost</th><th title="Minutes made up in pieces on the board">Made</th><th title="Net change in delay on the board">Net</th><th>Basis</th></tr></thead>'
  const tb = document.createElement('tbody')
  for (const e of rows.slice(0, 60)) {
    const tr = document.createElement('tr')
    const cell = (text, cls, title) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; if (title) td.title = title; tr.append(td) }
    cell(e.n, 'y-' + e.group, e.name + ' · ' + e.cat)
    cell(e.direction === 'UNASSIGNED' ? '–' : e.direction === 'DOWN' ? 'DN' : 'UP')
    cell(f1(e.lost)); cell(f1(e.made))
    cell(fNet(e.net), e.net > 0.05 ? 'y-lost' : e.net < -0.05 ? 'y-made' : '')
    cell(LOSS_BASIS[e.basis] || e.basis, e.basis === 'exact' ? '' : 'y-est',
      e.pieces.map(p => `${p.kind} ${p.from}${p.from !== p.to ? '→' + p.to : ''} ${fNet(p.minutes)} (${p.basis})`).join('\n'))
    tb.append(tr)
  }
  table.append(tb)
  const parts = [head, table]
  if (rows.length > 60) { const more = document.createElement('p'); more.className = 'y-head'; more.textContent = `Showing 60 of ${rows.length}, most minutes lost first.`; parts.push(more) }
  box.replaceChildren(...parts)
}
function renderYesterdayList(filters) {
  const box = $('yesterday-list')
  if (!yesterdayPick) { box.replaceChildren(); return }
  if (yesterdayPick.list) return renderPunctualityList(filters)
  if (yesterdayPick.loss !== undefined) return renderLossList(filters)
  const { board, status } = yesterdayPick
  const rows = yesterdayTrains(yesterdayList, board, status, filters)
  const boardName = board ? MONITORING_GROUPS.find(g => g.id === board)?.name : 'Division'
  const bandName = { right: 'right time', 'late-10': '1–10 min late', 'late-30': '11–30 min late', 'late-31': 'over 30 min late', 'no-report': 'no report' }[status] || 'all'
  const head = document.createElement('p')
  head.className = 'y-head'
  head.textContent = `${boardName} · ${bandName} · ${rows.length} train${rows.length === 1 ? '' : 's'}`
  const table = document.createElement('table')
  table.className = 'y-table'
  table.innerHTML = '<thead><tr><th>Train</th><th>Dir</th><th title="First halt on the board and delay there">In</th><th title="Last halt on the board and delay there">Out</th><th title="Net minutes lost on the board (Time lost by board); plus is time lost">±</th></tr></thead>'
  const tb = document.createElement('tbody')
  for (const e of rows.slice(0, 60)) {
    const tr = document.createElement('tr')
    const cell = (text, cls, title) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; if (title) td.title = title; tr.append(td) }
    cell(e.n, 'y-' + e.group, e.name + ' · ' + e.cat)
    cell(e.direction === 'UNASSIGNED' ? '–' : e.direction === 'DOWN' ? 'DN' : 'UP')
    cell(`${e.entry} ${fmtMin(e.entryDelay)}`)
    cell(`${e.exit} ${fmtMin(e.exitDelay)}`)
    const net = lossNet.get(`${e.n}|${e.start}|${e.board}`)
    cell(fNet(net), net > 0.05 ? 'y-lost' : net < -0.05 ? 'y-made' : '')
    tb.append(tr)
  }
  table.append(tb)
  const parts = [head, table]
  if (rows.length > 60) { const more = document.createElement('p'); more.className = 'y-head'; more.textContent = `Showing 60 of ${rows.length}, most delayed first.`; parts.push(more) }
  box.replaceChildren(...parts)
}
function bindYesterday() {
  // A train number in the Yesterday lists opens the train panel with that date's actual times.
  $('yesterday-list').addEventListener('click', e => {
    const td = e.target.closest('td')
    if (td && td.cellIndex === 0 && /^\d{5}$/.test(td.textContent.trim())) pickTrain(td.textContent.trim())
  })
  if (!STATIC) return
  $('run-mode').hidden = false
  $('run-mode').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) setRunMode(b.dataset.mode) })
  $('run-date').onchange = () => loadYesterday($('run-date').value)
  $('status-table').addEventListener('click', e => {
    const b = e.target.closest('[data-yboard]')
    if (!b || runMode !== 'yesterday') return
    yesterdayPick = { board: b.dataset.yboard, status: b.dataset.ystatus }
    updateManagementAndDashboard()
  })
  $('exit-lines').addEventListener('click', e => {
    const b = e.target.closest('[data-ylist]')
    if (!b || runMode !== 'yesterday') return
    const kind = pickKind(b)
    yesterdayPick = yesterdayPick?.list === b.dataset.ylist && (yesterdayPick.kind || '') === kind ? null : { list: b.dataset.ylist, kind }
    updateManagementAndDashboard()
  })
  $('loss-table').addEventListener('click', e => {
    const b = e.target.closest('[data-yloss]')
    if (!b || runMode !== 'yesterday') return
    yesterdayPick = yesterdayPick?.loss === b.dataset.yloss ? null : { loss: b.dataset.yloss }
    updateManagementAndDashboard()
  })
}

// ---------------------------------------------------------------- daily report (#report=YYYY-MM-DD)
// A page of its own, so it prints cleanly and can be bookmarked. Built by daily-report.js from the
// same lists as the Yesterday view, for all passenger-carrying trains (no direction or colour filter).
let reportFromApp = false
const reportDate = () => {
  const d = new URLSearchParams(location.hash.slice(1)).get('report')
  return d && /^\d{4}-\d\d-\d\d$/.test(d) ? d : ''
}
const reportLive = () => new URLSearchParams(location.hash.slice(1)).get('live') === '1'
// Today (or another day in the backend's day log): same report, from the NTES boards of eight stations.
async function loadLiveDay(date) {
  try {
    if (!NTES_API) throw Error('no backend')
    const res = await fetch(NTES_API + '/api/events?date=' + date, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25_000) })
    if (!res.ok) throw Error('events ' + res.status)
    const report = eventsToReport(await res.json(), { trains: data.trains })
    await ensureDistances()
    yesterdayReport = report
    yesterdayList = yesterdayEntries(report)
    punctualityList = punctualityEntries(report, exitDistances.failed ? {} : exitDistances)
    lossList = boardLoss(report, lossContext(boardDistances.failed ? {} : boardDistances, exitDistances.failed ? {} : exitDistances))
    lossNet = netIndex(lossList)
  } catch (err) {
    yesterdayReport = { failed: true, live: true, reason: String(err?.message || err) }
  }
}
const reportShift = () => { const s = +new URLSearchParams(location.hash.slice(1)).get('shift'); return SHIFTS.some(x => x.id === s) ? s : 0 }
// The day's lists, or only the runs of one shift.
function reportLists() {
  const shift = reportShift()
  if (!shift) return { rep: yesterdayReport, ent: yesterdayList, pun: punctualityList, los: lossList, shift: 0 }
  const rep = shiftReport(yesterdayReport, shift)
  const ex = exitDistances?.failed ? {} : exitDistances || {}, bd = boardDistances?.failed ? {} : boardDistances || {}
  return { rep, ent: yesterdayEntries(rep), pun: punctualityEntries(rep, ex), los: boardLoss(rep, lossContext(bd, ex)), shift }
}
// Reports section in the left panel: any date in the records, whole day or one shift.
async function bindReportsPanel() {
  if (!STATIC) { $('reports-sec').hidden = true; return }
  try {
    const idx = await (await fetch('actuals/index.json', { cache: 'no-store' })).json()
    const dates = [...(idx.dates || [])].reverse()
    const label = d => fmtDate(Date.parse(d + 'T12:00:00+05:30'))
    let live = []
    try {
      const res = NTES_API && await fetch(NTES_API + '/api/events', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25_000) })
      if (res?.ok) { const p = await res.json(); live = [...new Set([p.date, ...(p.days || [])])].filter(d => /^\d{4}-\d\d-\d\d$/.test(d) && !dates.some(x => x.date === d)).sort().reverse() }
    } catch { /* backend without the day log yet */ }
    $('rep-date').innerHTML = live.map(d => `<option value="live:${esc(d)}">${esc(label(d))} · live (NTES boards)</option>`).join('') +
      dates.map(d => `<option value="${esc(d.date)}">${esc(label(d.date))}${d.provisional ? ' · provisional' : ''}</option>`).join('') || '<option value="">No records</option>'
    if (!live.length) $('reports-sec').querySelector('.hint').textContent = 'Daily records (NTES-derived) arrive two days late. Today and yesterday appear here, live from the NTES boards, once the backend update with the day log is installed.'
  } catch { $('rep-date').innerHTML = '<option value="">Records unavailable</option>' }
  const go = what => { const v = $('rep-date').value; if (!v) return
    const isLive = v.startsWith('live:'), d = v.replace('live:', '')
    if (what === 'report') { reportFromApp = true; location.hash = `report=${d}` + (isLive ? '&live=1' : '') + (+$('rep-shift').value ? `&shift=${$('rep-shift').value}` : '') }
    else if (what === 'station') { if (isLive) { $('reports-sec').querySelector('.hint').textContent = 'The station view needs the full daily records; pick a date without “live”.'; return } location.hash = `station=BRC&date=${d}` }
    else location.hash = 'trend' }
  $('rep-go').onclick = () => go('report'); $('rep-station').onclick = () => go('station'); $('rep-trend').onclick = () => go('trend')
}
const boardName = id => id === 'division' ? 'Division' : (MONITORING_GROUPS.find(g => g.id === id)?.name || id)
const n1 = v => Number.isFinite(v) ? v.toFixed(1) : '—'
const net1 = v => Number.isFinite(v) ? (v > 0.05 ? '+' : v < -0.05 ? '−' : '') + Math.abs(v).toFixed(1) : '—'
const share = v => Number.isFinite(v) ? Math.round(100 * v) + '%' : '—'
function hideReport() {
  if ($('report-view').hidden) return
  $('report-view').hidden = true
  leavePage()
}
function leavePage() {
  if (!$('report-view').hidden || !$('trend-view').hidden || !$('station-view').hidden) return
  document.body.classList.remove('page-mode')
  document.title = PAGE_TITLE
  fitted = false; drawStatic()
}
async function showReport() {
  const date = reportDate()
  if (!date || !STATIC) { hideReport(); return false }
  document.body.classList.add('page-mode')
  $('report-view').hidden = false
  document.title = `BRC ${reportShift() ? "shift " + reportShift() : "daily"} punctuality report · ${date}`
  if (reportLive()) {
    $('report-body').textContent = 'Loading the day log from the NTES boards…'
    await loadLiveDay(date)
  } else if (yesterdayReport?.meta?.date !== date || !lossList || yesterdayReport?.meta?.live) {
    $('report-body').textContent = 'Loading daily records…'
    await loadYesterday(date)
  }
  if (reportDate() !== date) return true
  if (runMode !== 'yesterday') setRunMode('yesterday')
  renderReport(date)
  window.scrollTo(0, 0)
  return true
}
function renderReport(date) {
  const body = $('report-body')
  if (!yesterdayReport || yesterdayReport.failed || yesterdayReport.meta?.date !== date) {
    body.innerHTML = reportLive()
      ? `<h1>Live punctuality report</h1><p>The day log for ${esc(date)} could not be loaded from the NTES backend${yesterdayReport?.reason ? ' (' + esc(yesterdayReport.reason) + ')' : ''}. It is available once the backend update with the day log is installed on the server.</p>`
      : `<h1>Daily punctuality report</h1><p>No daily records could be loaded for ${esc(date)}. Records are kept for the last 31 days.</p>`
    $('report-print').disabled = $('report-csv').disabled = true
    return
  }
  $('report-print').disabled = $('report-csv').disabled = false
  const L = reportLists()
  const d = buildDailyReport(L.rep, L.ent, L.pun, L.los)
  const liveQ = reportLive() ? '&live=1' : ''
  const shiftNav = `<p class="rv-shifts">${[{ id: 0, label: 'Whole day' }, ...SHIFTS].map(x => x.id === L.shift ? `<b>${x.id ? 'Shift ' + x.id + ' · ' : ''}${esc(x.label)}</b>` : `<a href="#report=${date}${liveQ}${x.id ? '&shift=' + x.id : ''}">${x.id ? 'Shift ' + x.id + ' · ' : ''}${esc(x.label)}</a>`).join(' · ')}</p>`
  const x = d.exit, s = d.start
  const day = fmtDate(Date.parse(d.date + 'T12:00:00+05:30'))
  const bandCols = ['TR', '1–10', '11–30', '>30', 'NR']
  const bandRow = (name, r, cls = '') => `<tr class="${cls}"><th scope="row">${esc(name)}</th><td>${r.total}</td>${bandCols.map(k => `<td>${r[k]}</td>`).join('')}<td>${pct(r.TR, r.valid)}</td></tr>`
  const lossRow = (name, r, cls = '') => `<tr class="${cls}"><th scope="row">${esc(name)}</th><td>${r.trains}</td><td>${n1(r.lost)}</td><td>${n1(r.made)}</td><td>${net1(r.net)}</td><td>${r.losing}</td><td>${share(r.estimatedShare)}</td><td>${net1(r.boundary)}</td><td>${r.notAttributedTrains ? `${net1(r.notAttributed)} (${r.notAttributedTrains})` : '—'}</td></tr>`
  const exitLine = x.withEstimates
    ? `measured ${x.measured.right}/${x.measured.valid} · estimated ${x.estimated.right}/${x.estimated.valid}`
    : `measured exits only · estimated exits ${pct(x.estimated.right, x.estimated.valid)} (${x.estimated.right}/${x.estimated.valid}), not included`
  body.innerHTML = `
  <header class="rv-head">
    <h1>Vadodara Division · ${d.shift ? 'Shift ' + d.shift.id + ' punctuality report' : 'Daily punctuality report'}</h1>
    <p class="rv-date">${esc(day)}${d.shift ? ' · ' + esc(d.shift.label) + ' IST' : ''}${d.provisional ? ' <span class="rv-prov">Provisional</span>' : ''}</p>
    ${shiftNav}
    ${yesterdayReport.meta?.live ? `<p class="rv-live"><b>Live report</b> from the NTES boards of ${esc((yesterdayReport.meta.attribution || '').replace('NTES boards of ', ''))}, as of ${esc(fmtTime(Date.parse(yesterdayReport.meta.built_at)).slice(0, 5))} IST${yesterdayReport.meta.partial ? '; the day is still running, so later trains are not in it yet' : ''}. Only those stations are covered, so exits at GER are estimated from ANND/ADI. The public daily records replace it two days later.</p>` : ''}
    <p class="rv-meta">Passenger-carrying trains, ${d.shift ? 'leaving the division (last halt inside it) between ' + esc(d.shift.label) : '00:00–24:00'} IST, ${d.runs} runs. Actual times: ${esc(d.attribution)} (${esc(d.licence)}).
      Daily files used: ${esc(d.files.join(', ') || '—')}. Data built: ${esc(d.builtAt || '—')}.${d.provisional ? ' Trains still running are added as later files arrive.' : ''}</p>
  </header>
  <section class="rv-sec">
    <h2>Division summary</h2>
    <div class="rv-kpis">
      <div><span class="rv-big">${pct(x.right, x.valid)}</span><span>Exit right time (${x.right}/${x.valid})</span><small>${esc(exitLine)} · not counted ${x.notCounted}</small></div>
      <div><span class="rv-big">${pct(s.right, s.valid)}</span><span>Right-time start (${s.right}/${s.valid})</span><small>Trains starting in the division${s.noReport ? ` · no report ${s.noReport}` : ''}</small></div>
    </div>
    <h3>Section-wise running position</h3>
    <table class="rv-table"><thead><tr><th>Board</th><th>Total</th>${bandCols.map(k => `<th>${k}</th>`).join('')}<th>RT%</th></tr></thead>
      <tbody>${d.boardBands.map(b => bandRow(b.name, b)).join('')}${bandRow('Division', d.divisionRow, 'rv-total')}</tbody></table>
    <p class="rv-note">Each train is banded at its last halt on a board; the Division row counts each train once, at its last halt in the division. RT% leaves out NR.</p>
  </section>
  <section class="rv-sec">
    <h2>Time lost by board</h2>
    <table class="rv-table"><thead><tr><th>Board</th><th>Trains</th><th>Lost (min)</th><th>Made up (min)</th><th>Net</th><th>Losing 5+ min</th><th>Est. split</th><th>Boundary (est.)</th><th>Not attributed</th></tr></thead>
      <tbody>${d.lossBoards.map(b => lossRow(b.name, b)).join('')}${lossRow('Division', d.divisionLoss, 'rv-total')}</tbody></table>
    <p class="rv-note">Net = time lost minus time made up on the board. Boundary estimates are not in Lost, Made up or Net.</p>
  </section>
  <section class="rv-sec">
    <h2>10 trains that lost most time in the division</h2>
    ${d.top.length ? `<table class="rv-table"><thead><tr><th>#</th><th>Train</th><th>Name</th><th>Dir</th><th>Lost in division (min)</th><th>Board where most was lost</th></tr></thead><tbody>
      ${d.top.map((t, i) => `<tr><td>${i + 1}</td><th scope="row" class="rv-${esc(t.group)}">${esc(t.n)}</th><td class="rv-name">${esc(t.name)}</td><td>${t.direction === 'UNASSIGNED' ? '–' : t.direction === 'DOWN' ? 'DN' : 'UP'}</td><td>${net1(t.divisionNet)}</td><td>${esc(boardName(t.lostBoard))} (${net1(t.lostBoardNet)})</td></tr>`).join('')}
    </tbody></table>` : '<p>No train lost time in the division on this date.</p>'}
  </section>
  <section class="rv-sec">
    <h2>Results by train group</h2>
    <table class="rv-table"><thead><tr><th>Group</th><th>Exit RT</th><th>Right-time start</th></tr></thead><tbody>
      ${d.groupResults.filter(g => g.exit.valid + g.exit.notCounted + g.start.valid + g.start.noReport > 0).map(g => `<tr><th scope="row" class="rv-${esc(g.group)}">${esc(g.label)}</th><td>${pct(g.exit.right, g.exit.valid)} (${g.exit.right}/${g.exit.valid})</td><td>${pct(g.start.right, g.start.valid)} (${g.start.right}/${g.start.valid})</td></tr>`).join('')}
    </tbody></table>
  </section>
  <section class="rv-sec rv-foot">
    <h2>Notes</h2>
    <ol>${d.footnotes.map(f => `<li>${esc(f)}</li>`).join('')}</ol>
    <p>Unofficial monitoring aid built from public, NTES-derived records. Not for train control.</p>
  </section>`
}
function downloadReportCSV() {
  const date = reportDate()
  if (!date || yesterdayReport?.meta?.date !== date) return
  const L = reportLists()
  const csv = buildDailyReportCSV(L.rep, L.ent, L.pun, L.los)
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = `BRC-${L.shift ? 'shift-' + L.shift : 'daily'}-report-${date}.csv`
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function bindReport() {
  if (!STATIC) return
  $('report-open').onclick = () => { if (!$('run-date').value) return; reportFromApp = true; location.hash = 'report=' + $('run-date').value }
  $('report-back').onclick = () => { if (reportFromApp) { reportFromApp = false; history.back() } else location.hash = '' }
  $('report-print').onclick = () => window.print()
  $('report-csv').onclick = downloadReportCSV
}

// ---------------------------------------------------------------- 30-day trend (#trend) and train history (#history=N)
// trend.json is built by build_trend.mjs after each daily update; train history reads the daily files.
const PAGE_TITLE = document.title
let trendData = null, trendFromApp = false
const dayReports = new Map()
const BOARD_COLOURS = ['#1d5fa8', '#c77c00', '#2a9d5c', '#8e44ad']
const trendRoute = () => {
  const q = new URLSearchParams(location.hash.slice(1))
  if (q.has('history')) return { history: (q.get('history') || '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6) }
  return q.has('trend') ? { history: '' } : null
}
const shortDay = d => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' }).format(Date.parse(d + 'T12:00:00+05:30'))
const rtRate = (r, v) => v ? 100 * r / v : null
function hideTrend() {
  if ($('trend-view').hidden) return
  $('trend-view').hidden = true
  leavePage()
}
async function showTrend() {
  const route = trendRoute()
  if (!route || !STATIC) { hideTrend(); return false }
  document.body.classList.add('page-mode')
  $('trend-view').hidden = false
  document.title = route.history ? `BRC train history · ${route.history}` : 'BRC 30-day punctuality trend'
  if (!trendData) {
    $('trend-body').textContent = 'Loading 30-day trend…'
    try {
      const res = await fetch('actuals/trend.json', { cache: 'no-store' })
      if (!res.ok) throw Error('trend ' + res.status)
      trendData = await res.json()
    } catch { trendData = { failed: true } }
  }
  if (!trendRoute()) return true
  renderTrend()
  if (route.history) {
    await showHistory(route.history)
    $('history-section')?.scrollIntoView()
  } else window.scrollTo(0, 0)
  return true
}
// Line chart as SVG. series: [{ name, colour, values: [number|null], bold }]; gaps break the line.
function lineChart(dates, series, { unit = '', min, max, zero = false, label = '', provisional = [] } = {}) {
  const W = 900, H = 230, L = 46, R = 14, T = 12, B = 30
  const all = series.flatMap(s => s.values).filter(Number.isFinite)
  if (!all.length) return '<p class="rv-note">No data.</p>'
  let lo = min ?? Math.min(...all), hi = max ?? Math.max(...all)
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0) }
  if (hi === lo) { hi += 1; lo -= 1 }
  const pad = (hi - lo) * 0.06; if (min === undefined) lo -= pad; if (max === undefined) hi += pad
  const x = i => L + (dates.length < 2 ? (W - L - R) / 2 : i * (W - L - R) / (dates.length - 1))
  const y = v => T + (hi - v) * (H - T - B) / (hi - lo)
  const ticks = 5, step = (hi - lo) / ticks
  let svg = `<svg class="rv-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">`
  for (let k = 0; k <= ticks; k++) {
    const v = lo + k * step
    svg += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="rv-grid"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${Math.round(v)}${unit}</text>`
  }
  if (zero && lo < 0 && hi > 0) svg += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" class="rv-zero"/>`
  const every = Math.max(1, Math.ceil(dates.length / 10))
  dates.forEach((d, i) => { if (i % every === 0 || i === dates.length - 1) svg += `<text x="${x(i).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(shortDay(d))}${provisional[i] ? '*' : ''}</text>` })
  for (const s of series) {
    let path = '', pen = false
    s.values.forEach((v, i) => { if (Number.isFinite(v)) { path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true } else pen = false })
    svg += `<path d="${path}" fill="none" stroke="${s.colour}" stroke-width="${s.bold ? 3 : 2}" stroke-linejoin="round"/>`
    s.values.forEach((v, i) => {
      if (!Number.isFinite(v)) return
      svg += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${s.bold ? 3.5 : 3}" fill="${provisional[i] ? '#fff' : s.colour}" stroke="${s.colour}" stroke-width="1.5"><title>${esc(s.name)} · ${esc(shortDay(dates[i]))}: ${v.toFixed(1)}${unit}${provisional[i] ? ' (provisional)' : ''}</title></circle>`
    })
  }
  return svg + '</svg>'
}
const legendHtml = series => `<div class="rv-legend">${series.map(s => `<span><i style="background:${s.colour}"></i>${esc(s.name)}</span>`).join('')}</div>`
function renderTrend() {
  const body = $('trend-body'), t = trendData
  if (!t || t.failed || !t.days?.length) { body.innerHTML = '<h1>30-day punctuality trend</h1><p>The trend could not be loaded.</p>'; return }
  const dates = t.days.map(d => d.date), prov = t.days.map(d => d.provisional)
  const boards = t.boards.map((b, i) => ({ ...b, colour: BOARD_COLOURS[i % BOARD_COLOURS.length] }))
  const rtSeries = [...boards.map(b => ({ name: b.name, colour: b.colour, values: t.days.map(d => rtRate(d.boards[b.id].right, d.boards[b.id].valid)) })),
    { name: 'Division', colour: '#111', bold: true, values: t.days.map(d => rtRate(d.division.right, d.division.valid)) }]
  const exitSeries = [{ name: 'Exit right time', colour: '#111', bold: true, values: t.days.map(d => rtRate(d.exit.right, d.exit.valid)) },
    { name: 'Right-time start', colour: '#2a9d5c', values: t.days.map(d => rtRate(d.start.right, d.start.valid)) }]
  const netSeries = boards.map(b => ({ name: b.name, colour: b.colour, values: t.days.map(d => d.boards[b.id].net) }))
  const avg = (vals) => { const v = vals.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
  const summaryRows = [...boards.map(b => ({ name: b.name, rt: avg(t.days.map(d => rtRate(d.boards[b.id].right, d.boards[b.id].valid))), net: avg(t.days.map(d => d.boards[b.id].net)), losing: avg(t.days.map(d => d.boards[b.id].losing)) })),
    { name: 'Division', total: true, rt: avg(t.days.map(d => rtRate(d.division.right, d.division.valid))), net: avg(t.days.map(d => d.division.net)), losing: avg(t.days.map(d => d.division.losing)) }]
  const chronic = t.chronic.slice(0, 40)
  const nameOf = id => boards.find(b => b.id === id)?.name || id
  body.innerHTML = `
  <header class="rv-head">
    <h1>Vadodara Division · 30-day punctuality trend</h1>
    <p class="rv-date">${esc(fmtDate(Date.parse(dates[0] + 'T12:00:00+05:30')))} – ${esc(fmtDate(Date.parse(dates.at(-1) + 'T12:00:00+05:30')))} · ${dates.length} days</p>
    <p class="rv-meta">Passenger-carrying trains, each day 00:00–24:00 IST. Actual times: ${esc(t.source || 'pjay-in daily records')}. Days marked * (hollow points) are provisional: trains still running are added as later files arrive.</p>
  </header>
  <section class="rv-sec">
    <h2>Averages over the period</h2>
    <table class="rv-table"><thead><tr><th>Board</th><th>Right time at last halt on board</th><th>Net minutes lost per day</th><th>Trains losing 5+ min per day</th></tr></thead><tbody>
      ${summaryRows.map(r => `<tr class="${r.total ? 'rv-total' : ''}"><th scope="row">${esc(r.name)}</th><td>${r.rt === null ? '—' : r.rt.toFixed(1) + '%'}</td><td>${net1(r.net)}</td><td>${r.losing === null ? '—' : r.losing.toFixed(1)}</td></tr>`).join('')}
    </tbody></table>
  </section>
  <section class="rv-sec">
    <h2>Right time at the last halt on each board</h2>
    ${legendHtml(rtSeries)}${lineChart(dates, rtSeries, { unit: '%', min: 0, max: 100, label: 'Right-time percentage per board per day', provisional: prov })}
    <p class="rv-note">Share of trains 0 minutes late or less at their last halt on the board; trains with no reported time are left out.</p>
  </section>
  <section class="rv-sec">
    <h2>Exit right time and right-time start</h2>
    ${legendHtml(exitSeries)}${lineChart(dates, exitSeries, { unit: '%', min: 0, max: 100, label: 'Division exit right time and right-time start per day', provisional: prov })}
    <p class="rv-note">Exit right time is judged where each train leaves the division (ST, GER, GDA) or at its terminal inside, measured and estimated exits together.</p>
  </section>
  <section class="rv-sec">
    <h2>Net minutes lost on each board</h2>
    ${legendHtml(netSeries)}${lineChart(dates, netSeries, { unit: '', zero: true, label: 'Net minutes lost per board per day', provisional: prov })}
    <p class="rv-note">Time lost minus time made up on the board, all trains of the day. Above zero means trains lost time on the board overall.</p>
  </section>
  <section class="rv-sec">
    <h2>Trains losing ${t.lossThreshold}+ minutes on the same board on ${t.chronicDays} or more days</h2>
    ${chronic.length ? `<table class="rv-table"><thead><tr><th>Train</th><th>Name</th><th>Board</th><th>Days</th><th>Minutes lost on those days</th><th>Average</th><th></th></tr></thead><tbody>
      ${chronic.map(c => `<tr><th scope="row" class="rv-${esc(c.group)}">${esc(c.n)}</th><td class="rv-name">${esc(c.name)}</td><td>${esc(nameOf(c.board))}</td><td>${c.days}</td><td>${n1(c.net)}</td><td>${n1(c.average)}</td><td><a href="#history=${encodeURIComponent(c.n)}">History</a></td></tr>`).join('')}
    </tbody></table>${t.chronic.length > chronic.length ? `<p class="rv-note">Showing 40 of ${t.chronic.length}, most days first.</p>` : ''}` : '<p>No train lost time on the same board that often.</p>'}
  </section>
  <section class="rv-sec" id="history-section">
    <h2>Train history</h2>
    <form id="history-form" class="rv-form"><label>Train number <input id="history-number" inputmode="numeric" maxlength="6" autocomplete="off"></label><button type="submit">Show</button></form>
    <div id="history-body"><p class="rv-note">Enter a train number, or choose History in the table above.</p></div>
  </section>
  <section class="rv-sec rv-foot"><p>Unofficial monitoring aid built from public, NTES-derived records. Not for train control.</p></section>`
  $('history-form').onsubmit = e => {
    e.preventDefault()
    const n = $('history-number').value.trim().toUpperCase().replace(/[^0-9A-Z]/g, '')
    if (n) location.hash = 'history=' + n
  }
}
async function loadAllReports() {
  const res = await fetch('actuals/index.json', { cache: 'no-store' })
  if (!res.ok) throw Error('index')
  const dates = ((await res.json()).dates || []).map(d => d.date)
  await Promise.all(dates.filter(d => !dayReports.has(d)).map(async d => {
    const r = await fetch('actuals/' + d + '.json', { cache: 'no-store' })
    if (r.ok) dayReports.set(d, await r.json())
  }))
  return dates.map(d => dayReports.get(d)).filter(Boolean)
}
async function showHistory(n) {
  const box = $('history-body')
  if (!box) return
  $('history-number').value = n
  box.innerHTML = '<p class="rv-note">Loading daily records…</p>'
  let rows
  try {
    const reports = await loadAllReports()
    await ensureDistances()
    const xd = exitDistances.failed ? {} : exitDistances, bd = boardDistances.failed ? {} : boardDistances
    rows = trainHistory(reports, n, xd, lossContext(bd, xd))
  } catch { box.innerHTML = '<p>Daily records could not be loaded.</p>'; return }
  if (trendRoute()?.history !== n) return
  if (!rows.length) { box.innerHTML = `<p>No runs of train ${esc(n)} halted in the division in the last ${dayReports.size} days.</p>`; return }
  const boards = trendData?.boards || MONITORING_GROUPS.map(g => ({ id: g.id, name: g.name }))
  const ran = rows.filter(r => r.status !== 'cancelled')
  const exitDelays = ran.map(r => r.exit && Number.isFinite(r.exit.delay) ? r.exit.delay : null)
  const divNet = ran.map(r => r.division)
  const series = [{ name: 'Delay at exit or terminal (min)', colour: '#111', bold: true, values: exitDelays },
    { name: 'Net minutes lost in the division', colour: '#c0262c', values: divNet }]
  const losing = boards.map(b => ({ ...b, days: ran.filter(r => (r.boards[b.id] ?? 0) >= 5).length, avg: (() => { const v = ran.map(r => r.boards[b.id]).filter(Number.isFinite); return v.length ? v.reduce((a, c) => a + c, 0) / v.length : null })() }))
  const delayTxt = h => `${esc(h.code)} ${fmtMin(Number.isFinite(h.dep) ? h.dep : h.arr)}`
  box.innerHTML = `
    <p><strong>${esc(n)}</strong> ${esc(rows[0].name)} · ${rows.length} run${rows.length === 1 ? '' : 's'}${rows.length > ran.length ? `, ${rows.length - ran.length} cancelled` : ''}</p>
    <table class="rv-table"><thead><tr><th>Board</th><th>Average net (min)</th><th>Runs losing 5+ min</th></tr></thead><tbody>
      ${losing.map(b => `<tr><th scope="row">${esc(b.name)}</th><td>${net1(b.avg)}</td><td>${b.days} of ${ran.length}</td></tr>`).join('')}
    </tbody></table>
    ${ran.length > 1 ? legendHtml(series) + lineChart(ran.map(r => r.start), series, { zero: true, label: `Train ${n}: exit delay and minutes lost per run` }) : ''}
    <table class="rv-table rv-hist"><thead><tr><th>Start</th><th>Halts in the division (delay)</th>${boards.map(b => `<th>${esc(b.name.replace(' Board', ''))}</th>`).join('')}<th>Division</th><th>Exit</th></tr></thead><tbody>
      ${rows.map(r => r.status === 'cancelled'
        ? `<tr><th scope="row">${esc(shortDay(r.start))}</th><td class="rv-name" colspan="${boards.length + 3}">Cancelled</td></tr>`
        : `<tr><th scope="row">${esc(shortDay(r.start))}</th><td class="rv-name">${r.halts.map(delayTxt).join(' → ')}</td>${boards.map(b => `<td>${net1(r.boards[b.id])}</td>`).join('')}<td>${net1(r.division)}${r.estimatedSplit ? '*' : ''}</td><td>${r.exit ? `${esc(r.exit.at || '')} ${fmtMin(r.exit.delay)}${r.exit.kind === 'estimated' ? ' est.' : ''}` : '—'}</td></tr>`).join('')}
    </tbody></table>
    <p class="rv-note">Delay is minutes late at departure (arrival at the last halt). Board columns are net minutes lost (+) or made up (−) on the board; * includes an estimated split between boards. Start is the date the train left its origin.</p>`
}
function bindTrend() {
  if (!STATIC) return
  $('trend-open').onclick = () => { trendFromApp = true; location.hash = 'trend' }
  $('trend-back').onclick = () => { trendFromApp = false; location.hash = '' }
  $('trend-print').onclick = () => window.print()
}
// ---------------------------------------------------------------- station view
// #station=BRC&date=YYYY-MM-DD. Actual times from the public daily records; planned platforms only from
// platform charts the user loads on this PC (kept in this browser, never uploaded or published).
let stationFromApp = false, pfCharts = loadCharts(), stationWindow = 'all'
const STATION_COLOURS = { premium: '#d81b60', express: '#c62828', local: '#1565c0', unknown: '#777' }
const hhmm = t => Number.isFinite(t) ? String(Math.floor(((t % 1440) + 1440) % 1440 / 60)).padStart(2, '0') + ':' + String(((t % 60) + 60) % 60).padStart(2, '0') + (t >= 1440 ? ' +1' : t < 0 ? ' −1' : '') : '—'
const stationRoute = () => {
  const p = new URLSearchParams(location.hash.slice(1))
  const code = (p.get('station') || '').toUpperCase()
  if (!p.has('station')) return null
  const date = p.get('date')
  return { code: /^[A-Z]{1,5}$/.test(code) ? code : '', date: date && /^\d{4}-\d\d-\d\d$/.test(date) ? date : '' }
}
function hideStation() {
  if ($('station-view').hidden) return
  $('station-view').hidden = true
  leavePage()
}
async function showStation() {
  const route = stationRoute()
  if (!route || !STATIC) { hideStation(); return false }
  document.body.classList.add('page-mode')
  $('station-view').hidden = false
  const box = $('station-body')
  let dates
  try {
    const res = await fetch('actuals/index.json', { cache: 'no-store' })
    if (!res.ok) throw Error('index')
    dates = (await res.json()).dates || []
  } catch { box.innerHTML = '<p>The daily records could not be loaded.</p>'; return true }
  const date = route.date || $('run-date').value || dates.at(-1)?.date
  if (!dates.some(d => d.date === date)) { box.innerHTML = `<p>No daily records for ${esc(date)}. Records are kept for the last ${dates.length} days.</p>`; return true }
  if (!dayReports.has(date)) {
    box.textContent = 'Loading daily records…'
    const r = await fetch('actuals/' + date + '.json', { cache: 'no-store' })
    if (r.ok) dayReports.set(date, await r.json())
  }
  const now = stationRoute()
  if (!now || (now.code || '') !== route.code || (now.date && now.date !== route.date)) return true
  renderStation(dayReports.get(date), route.code || 'BRC', date, dates)
  return true
}
function pfTimeline(rows, clashes, platforms, [from, to]) {
  const W = 1000, L = 46, lane = 26, sub = 11, H = 22 + platforms.length * lane
  const x = t => L + (Math.min(Math.max(t, from), to) - from) / (to - from) * (W - L - 6)
  const clashed = new Set(clashes.flatMap(c => [c.a.n + '|' + c.a.sch, c.b.n + '|' + c.b.sch]))
  const ticks = [], step = to - from > 720 ? 120 : 60
  for (let t = from; t <= to; t += step) ticks.push(`<line x1="${x(t)}" x2="${x(t)}" y1="16" y2="${H}" class="tl-grid"/><text x="${x(t)}" y="11" text-anchor="middle">${hhmm(t).slice(0, 5)}</text>`)
  const bars = platforms.map((pf, i) => {
    const y = 20 + i * lane
    const mine = rows.filter(r => r.pf === pf)
    const parts = [`<text x="4" y="${y + 15}" class="tl-pf">PF ${esc(pf)}</text><line x1="${L}" x2="${W - 6}" y1="${y + lane - 2}" y2="${y + lane - 2}" class="tl-sep"/>`]
    for (const r of mine) {
      const a = Number.isFinite(r.pfArr) ? r.pfArr : r.pfDep - 2, d = Number.isFinite(r.pfDep) ? r.pfDep : r.pfArr + 2
      if (Number.isFinite(a) && d > from && a < to) parts.push(`<rect x="${x(a)}" y="${y + 1}" width="${Math.max(2, x(d) - x(a))}" height="${sub - 2}" class="tl-plan"><title>${esc(r.n)} planned ${hhmm(r.pfArr)}–${hhmm(r.pfDep)}</title></rect>`)
      const o = occupancy(r)
      if (o && o[1] > from && o[0] < to) {
        const w = Math.max(3, x(o[1]) - x(o[0]))
        const bad = clashed.has(r.n + '|' + r.sch)
        parts.push(`<rect x="${x(o[0])}" y="${y + sub}" width="${w}" height="${sub}" fill="${STATION_COLOURS[r.group]}"${bad ? ' class="tl-clash"' : ''}><title>${esc(r.n)} ${esc(r.name)} actual ${hhmm(r.actArr)}–${hhmm(r.actDep)}${bad ? ' · overlapped another train planned on this platform' : ''}</title></rect>`)
        if (w >= 30) parts.push(`<text x="${x(o[0]) + 2}" y="${y + sub + 9}" class="tl-no">${esc(r.n)}</text>`)
      }
    }
    return parts.join('')
  }).join('')
  return `<svg class="rv-chart tl" viewBox="0 0 ${W} ${H + 4}" role="img" aria-label="Platform occupation, planned and actual">${ticks.join('')}${bars}</svg>`
}
function renderStation(report, code, date, dates) {
  const box = $('station-body')
  const stations = divisionStations(report)
  const chart = pfCharts[code] || null
  const rows = withPlatforms(stationRows(report, code), chart, date)
  const sum = stationSummary(rows)
  const clashes = chart ? platformClashes(rows) : []
  const name = data?.stations?.[code]?.[2] || ''
  document.title = `BRC station view · ${code} · ${date}`
  const loaded = Object.keys(pfCharts).sort()
  const order = [...loaded.filter(c => stations.some(s => s.code === c)), ...stations.map(s => s.code).filter(c => !loaded.includes(c))]
  const windows = { all: [0, 1440], '0': [0, 360], '6': [360, 720], '12': [720, 1080], '18': [1080, 1440] }
  const rate = (r, v) => v ? `${Math.round(100 * r / v)}% <small>(${r}/${v})</small>` : '—'
  const unplanned = chart ? rows.filter(r => !r.pf) : []
  box.innerHTML = `
  <header class="rv-head">
    <h1>${esc(code)}${name ? ' · ' + esc(name) : ''} · Station view</h1>
    <p class="rv-date">${esc(fmtDate(Date.parse(date + 'T12:00:00+05:30')))}${report.meta?.provisional ? ' <span class="rv-prov">Provisional</span>' : ''}</p>
    <p class="rv-meta">Passenger-carrying trains with a scheduled time at ${esc(code)} between 00:00 and 24:00 IST. Actual times: ${esc(report.meta?.attribution || 'public daily records')} (${esc(report.meta?.licence || '')}).</p>
  </header>
  <form class="rv-form st-form">
    <label>Station <select id="st-code">${order.map(c => `<option value="${esc(c)}"${c === code ? ' selected' : ''}>${esc(c)}${loaded.includes(c) ? ' · PF chart' : ''}</option>`).join('')}</select></label>
    <label>Date <select id="st-date">${[...dates].reverse().map(d => `<option value="${d.date}"${d.date === date ? ' selected' : ''}>${esc(fmtDate(Date.parse(d.date + 'T12:00:00+05:30')))}${d.provisional ? ' · provisional' : ''}</option>`).join('')}</select></label>
    <button type="button" id="pf-load">Load platform charts…</button>
    ${loaded.length ? `<button type="button" id="pf-clear">Remove charts from this PC</button>` : ''}
  </form>
  <p class="rv-note st-pfnote">${loaded.length
    ? `Platform charts on this PC: ${loaded.map(c => `${esc(c)} (exported ${esc(pfCharts[c].exported || '?')}, ${pfCharts[c].entries.length} trains)`).join(', ')}. Kept in this browser only; not uploaded or published.`
    : 'No platform charts on this PC. Load the ICMS platform occupation chart files (.xlsx) to add planned platforms. They are read in this browser and kept on this PC only; nothing is uploaded or published.'}</p>
  <h2>Summary</h2>
  <table class="rv-table"><thead><tr><th>Trains</th><th>Arrived right time</th><th>Departed right time</th><th>Right-time start (trains starting here)</th><th>Average departure delay</th><th>Minutes lost at station</th><th>Trains losing 5+ min here</th>${chart ? '<th>Planned-platform overlaps</th>' : ''}</tr></thead>
  <tbody><tr><td>${sum.trains}</td><td>${rate(sum.arrivals.right, sum.arrivals.valid)}</td><td>${rate(sum.departures.right, sum.departures.valid)}</td><td>${rate(sum.starts.right, sum.starts.valid)}</td><td>${Number.isFinite(sum.meanDepDelay) ? sum.meanDepDelay.toFixed(1) + ' min' : '—'}</td><td>${sum.lostMinutes} <small>(made up ${sum.madeMinutes})</small></td><td>${sum.losing5}</td>${chart ? `<td>${clashes.length}</td>` : ''}</tr></tbody></table>
  ${chart ? `
  <h2>Platform occupation</h2>
  <div class="rv-legend"><span><i class="tl-key-plan"></i>Planned (chart)</span><span><i style="background:${STATION_COLOURS.premium}"></i>Rajdhani, Shatabdi, Vande Bharat…</span><span><i style="background:${STATION_COLOURS.express}"></i>Mail/Express</span><span><i style="background:${STATION_COLOURS.local}"></i>Passenger, MEMU, DEMU</span><span><i class="tl-key-clash"></i>Overlap on planned PF</span>
    <span class="st-win">${Object.keys(windows).map(k => `<button type="button" data-win="${k}" aria-pressed="${k === stationWindow}">${k === 'all' ? 'All day' : hhmm(windows[k][0]).slice(0, 2) + '–' + hhmm(windows[k][1] % 1440 || 1440).slice(0, 2).replace('00', '24')}</button>`).join('')}</span></div>
  ${pfTimeline(rows, clashes, chart.platforms, windows[stationWindow] || windows.all)}
  <p class="rv-note">Upper bar: planned time on the platform from the chart. Lower bar: actual arrival to departure from the daily records, on the planned platform (the records do not say which platform was actually used). Overlapping actual stays on one planned platform mean one train was taken on another line.</p>
  ${clashes.length ? `<table class="rv-table"><thead><tr><th>From</th><th>PF</th><th>Trains</th><th>Overlap</th></tr></thead><tbody>${clashes.map(c => `<tr><td>${hhmm(c.from)}</td><td>${esc(c.pf)}</td><td class="rv-name">${esc(c.a.n)} ${esc(c.a.name)} · ${esc(c.b.n)} ${esc(c.b.name)}</td><td>${c.minutes} min</td></tr>`).join('')}</tbody></table>` : ''}
  ${unplanned.length ? `<p class="rv-note">Not on the chart: ${unplanned.map(r => esc(r.n)).join(', ')}.</p>` : ''}` : ''}
  <h2>Trains</h2>
  <table class="rv-table st-table"><thead><tr><th>Train</th><th>Name</th><th>From → To</th>${chart ? '<th>PF</th>' : ''}<th>Sch arr</th><th>Act arr</th><th>Late arr</th><th>Sch dep</th><th>Act dep</th><th>Late dep</th><th>Lost here</th></tr></thead><tbody>
  ${rows.map(r => `<tr${Number.isFinite(r.lost) && r.lost >= 5 ? ' class="st-lost"' : ''}><td><a href="#history=${esc(r.n)}" style="color:${STATION_COLOURS[r.group]}">${esc(r.n)}</a></td><td class="rv-name">${esc(r.name)}</td><td class="rv-name">${esc(r.from)} → ${esc(r.to)}</td>${chart ? `<td>${r.pf ? esc(r.pf) + (r.pfOtherDay ? '*' : '') : '—'}</td>` : ''}<td>${r.starts ? 'Starts' : hhmm(r.schArr)}</td><td>${r.starts ? '' : hhmm(r.actArr)}</td><td>${fmtMin(r.arrDelay)}</td><td>${r.ends ? 'Ends' : hhmm(r.schDep)}</td><td>${r.ends ? '' : hhmm(r.actDep)}</td><td>${fmtMin(r.depDelay)}</td><td>${fmtMin(r.lost)}</td></tr>`).join('')}
  </tbody></table>
  <p class="rv-note">Late = minutes behind schedule (right time is 0 or less). Lost here = late departure minus late arrival.${chart ? ' PF* = the chart lists this train on other days only.' : ''} Train numbers open the train's 30-day history.</p>
  <p class="rv-note">Unofficial monitoring aid built from public, NTES-derived records. Not for train control.</p>`
  const go = (c, d) => { location.hash = `station=${c}&date=${d}` }
  $('st-code').onchange = e => go(e.target.value, date)
  $('st-date').onchange = e => go(code, e.target.value)
  $('pf-load').onclick = () => $('pf-files').click()
  if ($('pf-clear')) $('pf-clear').onclick = () => { clearCharts(); pfCharts = {}; renderStation(report, code, date, dates) }
  box.querySelectorAll('[data-win]').forEach(b => b.onclick = () => { stationWindow = b.dataset.win; renderStation(report, code, date, dates) })
  $('pf-files').onchange = async e => {
    const problems = []
    for (const f of e.target.files) {
      try { const c = await readChartFile(await f.arrayBuffer()); pfCharts[c.station] = c; if (c.unparsed.length) problems.push(`${f.name}: ${c.unparsed.length} lines not read`) }
      catch (err) { problems.push(`${f.name}: ${err.message}`) }
    }
    e.target.value = ''
    if (!saveCharts(pfCharts)) problems.push('Could not keep the charts in this browser (storage full or blocked); they will be lost on reload.')
    renderStation(report, code, date, dates)
    if (problems.length) box.querySelector('.st-pfnote').insertAdjacentHTML('afterend', `<p class="rv-note st-warn">${problems.map(esc).join('<br>')}</p>`)
  }
}
function bindStation() {
  if (!STATIC) return
  $('station-open').onclick = () => { stationFromApp = true; location.hash = `station=BRC&date=${$('run-date').value || ''}` }
  $('station-back').onclick = () => { stationFromApp = false; location.hash = '' }
  $('station-print').onclick = () => window.print()
}
// A page view (report, trend, history, station) must never open under a modal dialog: the dialog
// would stay on top, invisible, and block every click (e.g. after browser Back from the Supervisor).
function closeOverlays() {
  for (const id of ['supervisor', 'hub', 'perf']) if ($(id)?.open) $(id).close()
  if (kpiOpen) { kpiOpen = null; renderKpiPop() }
}
function route() {
  if (STATIC && (reportDate() || trendRoute() || stationRoute())) closeOverlays()
  if (STATIC && reportDate()) { hideTrend(); hideStation(); showReport(); return true }
  if (STATIC && trendRoute()) { hideReport(); hideStation(); showTrend(); return true }
  if (STATIC && stationRoute()) { hideReport(); hideTrend(); showStation(); return true }
  hideReport(); hideTrend(); hideStation()
  return followRecord()
}

async function init() {
  const res = await fetch(STATIC ? 'snapshot.json' : '/api/snapshot', { cache: 'no-store' })
  if (!res.ok) throw Error('snapshot')
  data = await res.json()
  data.trains ||= {}; data.facilities ||= {}; data.basemap ||= { rails: [], land: [] }; data.paths ||= {}
  distances = checkedDistances(data)
  legs = (data.legs || []).filter(l => Array.isArray(l) && l.length >= 13)
  $('section').replaceChildren()
  $('section').add(new Option('All Sections', ''))
  for(const g of MONITORING_GROUPS) $('section').add(new Option(g.name+' · '+g.description,g.id))
  const categories=new Set(Object.values(data.trains).map(trainClass))
  for(const [key,[,name]] of Object.entries(classes)) if(categories.has(key)) $('category').add(new Option(name,key))
  if (localStorage.getItem('brc-sidebar-collapsed') === '1') toggleSidebar(true)
  if (localStorage.getItem('brc-dashboard-collapsed') === '1') toggleDashboard(true)
  bindControls(); bindYesterday(); bindReport(); bindTrend(); bindStation(); bindReportsPanel(); legend(); drawStatic(); health()
  window.addEventListener('hashchange', route)
  if (!route() && VIEW.get('view')==='boards'){
    $('su-cycle').checked=true
    openSupervisor('four')
  }
  if (WALL) {
    // Unattended display: re-fit on resize and reload every 6 h to pick up new data feeds.
    window.addEventListener('resize', () => setTimeout(reflow, 200))
    setTimeout(() => location.reload(), 6 * 3600 * 1000)
    const hint = document.createElement('div'); hint.id = 'wallhint'
    hint.textContent = SAVER ? 'Screen saver · move the mouse or press a key to return' : 'Wall display · press Alt+F4 to close'
    document.body.append(hint); setTimeout(() => hint.classList.add('gone'), 6000)
  }
  if (NTES_API) {
    $('credit').append(' · Live delays: NTES (Indian Railways), unofficial')
    pollNtes()
    setInterval(pollNtes, 10_000)
    document.addEventListener('visibilitychange', pollNtes)
  }
  requestAnimationFrame(loop)
}
init().catch(err => {
  console.error(err)
  if ($('count')) $('count').textContent = 'Schedule unavailable'
  $('note').textContent = 'Local schedule could not be loaded. Check that the backend is running (START_APP) and that the import has been run.'
})

let hubCode='BRC'
function openBoard(c) {
  if (!data) return
  hubCode=c
  if (!$('hub').open) $('hub').showModal()
  $('hub-tabs').innerHTML=Object.entries(hubs).map(([id,name])=>`<button data-hub="${id}" aria-pressed="${c===id}">${name} · ${id}</button>`).join('')
  $('hub-scroll').scrollTop=0
  drawBoard()
}
$('open-board').onclick=()=>openBoard(Object.hasOwn(hubs,selStation)?selStation:hubCode)
$('hub-tabs').onclick=e=>{if(e.target.dataset.hub) openBoard(e.target.dataset.hub)}
$('hub-close').onclick=()=>$('hub').close()
const feeds=new Map()
const hubKey=()=>hubCode+'/'+$('hub-hours').value
$('hub-live').onclick=async()=>{
  if (!live) return
  const key=hubKey()
  feeds.set(key,{message:'Checking Loko…'})
  drawBoard()
  try { feeds.set(key,await stationLookup(hubCode,+$('hub-hours').value)) }
  catch(err) { feeds.set(key,{message:err.message+' · Timetable retained'}) }
  drawBoard()
}
$('hub-hours').onchange=$('hub-type').onchange=()=>openBoard(hubCode)
$('hub-rows').onclick=e=>{
  const t=e.target.closest('button[data-run]')
  if (!t) return
  $('hub').close()
  selectedDays.set(t.dataset.run,+t.dataset.origin)
  pickTrain(t.dataset.run)
}

function drawBoard() {
  const ms=simNow(), {day,tod}=istParts(ms)
  const feed=live?feeds.get(hubKey()):null
  $('hub-live').disabled=!live || feed?.message==='Checking Loko…'
  const type=$('hub-type').value
  const rows=stationBoard(legs,hubCode,day,tod,+$('hub-hours').value*3600,3600)
  const passes=new Set(rows.filter(e=>e.type==='pass').map(e=>[e.number,e.origin,e.abs,e.variant].join('/')))
  const time=at=>{
    if(at==null) return '—'
    const diff=istParts(at).day-day
    return fmtTime(at).slice(0,5)+(diff?' ('+(diff>0?'+':'')+diff+'d)':'')
  }
  let covered=0,total=0
  const html=rows.map(e=>{
    if(type && e.type!==type) return ''
    if(e.type==='dep' && passes.has([e.number,e.origin,e.abs,e.variant].join('/'))) return ''
    const rep=live ? reportFor(e.number,e.origin,e.variant) : null
    const r=boardReading(e,hubCode,feed?.events,rep,ms)
    // No time reported for this station: timetable + the train's current running delay, marked ~.
    const runDelay=kept(rep && ageReport(rep)) && !rep.cancelled ? (rep.latest?.delay ?? rep.delay) : null
    if(r.actual==null && r.expected==null && !r.state && Number.isFinite(runDelay)){
      const tt=e.abs*1000-19800000
      r.expected=tt+Math.round(runDelay)*60000; r.estimated=true; r.delta=Math.round(runDelay); r.stamp=rep.stamp
      r.state=(rep.source||'live')+' delay'
    }
    total++
    if(r.actual!=null || r.expected!=null) covered++
    const event={arr:'Arrival',dep:'Departure',pass:'Pass'}[e.type]
    const direction=e.type==='dep'?'to ':'from '
    return `<tr><td><button data-run="${esc(e.number)}" data-origin="${e.origin}" title="Open train · origin ${isoDate(e.origin)}">${esc(e.number)}</button> ${esc(data.trains[e.number]?.name||'')}</td>
      <td>${event}<small>${direction}${esc(e.other)}</small></td>
      <td>${time(e.abs*1000-19800000)}</td><td class="observed">${time(r.actual)}</td>
      <td class="forecast">${r.estimated?'~':''}${time(r.expected)}</td><td>${r.delta==null?'—':(r.estimated?'~':'')+lateHM(r.delta)}</td>
      <td>${esc(r.platform||'—')}</td><td>${r.state||''} ${time(r.stamp)}</td></tr>`
  }).join('') || (type==='pass'?'<tr><td colspan="8">No explicit pass timings in this timetable window.</td></tr>':'<tr><td colspan="8">No scheduled events in this window.</td></tr>')
  const output=$('hub-rows')
  if(output._last!==html){output.innerHTML=html;output._last=html}
  const status=!live?'Replay · timetable only':feed?.message || (feed?.at?'Checked '+time(feed.at):ntes.fresh()?'NTES '+time(ntes.sync):'Check live station for updates')
  const message=isoDate(day)+' · '+time(ms)+' IST · '+status+' · '+covered+'/'+total+' events with actual or expected times'
  if($('hub-state').textContent!==message) $('hub-state').textContent=message
}


const groupLabel=id=>id==='other'?'No board':id?MONITORING_GROUPS.find(g=>g.id===id)?.name || 'No board':'Division'
const groupIds=['',...MONITORING_GROUPS.map(g=>g.id),'other']
const groupsOf=leg=>routeInfo(leg).groups
const groupText=ids=>ids.map(groupLabel).join(' → ')||'Unassigned'
const minutesText=s=>s==null?'—':String(Math.round(s/6)/10)
function perfItems() {
  const {day,tod}=istParts(simNow())
  const items=[]
  const seen=new Set()
  for(const leg of legs){
    const run=legState(leg,day,tod)
    if(!run) continue
    const n=leg[0], variant=leg[13], key=reportKey(n,run.originDay,PROVIDER,variant)
    if(seen.has(key)) continue
    seen.add(key)
    if(outsideLeg(leg)) continue
    const report=live ? reportFor(n,run.originDay,variant) : null
    const fresh=!!(report && !ageReport(report).old && !report.cancelled && !report.diverted && report.latest)
    const service=legs.filter(l=>l[0]===n && l[13]===variant)
    const metrics=performanceFor(service,distances,fresh?report:null,run.originDay)
    // A train's own report with two timed stations wins; otherwise the delay change between its last two places.
    const segment=metrics.latest || (live ? trail.segment(n,run.originDay) : null)
    const groups=groupsOf(leg)
    const observed=segment?groupsOf([n,segment.a,segment.b]):[]
    items.push({n,variant,day:run.originDay,groups,observed,segment,halts:metrics.halts,fresh,
      route:leg[1]+'–'+leg[2],status:!live?'Replay':report?.cancelled?'Cancelled':report?.diverted?'Diverted':
        report?.old?'Stale':!fresh&&!segment?'No report':!segment?'One reading so far':fmtTime(segment.at).slice(0,5)+(segment.fromTrail?' · delay change':'')})
  }
  return items
}
function drawPerformance() {
  if(!$('perf').open) return
  const observedBasis=$('pbasis').value==='observed'
  const items=perfItems(), selected=$('pgroup').value
  if(observedBasis) for(const item of items) item.groups=item.observed
  const summary=groupIds.map(id=>{
    const x=performanceSummary(items,id)
    return `<tr><td><button data-pgroup="${id}" class="${id===selected?'on':''}">${groupLabel(id)}</button></td>
      <td>${x.rows.length}</td><td>${x.missing}</td><td>${x.matched}</td>
      <td>${minutesText(x.loss)}</td><td>${minutesText(x.gain)}</td><td>${minutesText(x.recovered)}</td><td>${minutesText(x.added)}</td></tr>`
  }).join('')
  const rows=performanceSummary(items,selected).rows
  const detail=rows.map(({n,day,route,segment:s,status,observed})=>s?.fromTrail?
    `<tr><td><button data-htrain="${esc(n)}">${esc(n)}</button> ${isoDate(day)}</td><td>${esc(route)}</td>
    <td>${esc(s.a+' → '+s.b)} · ${groupText(observed)}</td><td>${status}</td>
    <td colspan="2">delay ${s.entryDelay/60>=0?'+':''}${s.entryDelay/60} → ${s.exitDelay/60>=0?'+':''}${s.exitDelay/60} min</td>
    <td>${minutesText(s.gain)}</td><td>${minutesText(s.recovery)}</td></tr>`:
    `<tr><td><button data-htrain="${esc(n)}">${esc(n)}</button> ${isoDate(day)}</td><td>${esc(route)}</td>
    <td>${s?esc(s.a+'–'+s.b)+' · '+groupText(observed):'—'}</td><td>${live&&!s?`<button data-openrun="${esc(n)}" data-oday="${day}" title="Open train to request report">${status} ↗</button>`:status}</td>
    <td>${minutesText(s?.scheduled)}${s&&durationMatch(n,s)?' ✓':''}</td><td>${minutesText(s?.actual)}</td>
    <td>${minutesText(s?.gain)}</td><td>${minutesText(s?.recovery)}</td></tr>`).join('')
  const halts=rows.flatMap(x=>x.halts.map(h=>({...h,n:x.n}))).sort((a,b)=>b.excess-a.excess)
  const stopRows=halts.map(h=>`<tr><td>${esc(h.code)}</td><td>${esc(h.n)}</td><td>${fmtTime(h.at)}</td><td>${minutesText(h.scheduled)}${durationMatch(h.n,h,true)?' ✓':''}</td><td>${minutesText(h.actual)}</td><td>${minutesText(h.excess)}</td></tr>`).join('')
  const content=`<p>All active services · ${live?'Current IST':'Replay · reports disabled'} · Minutes · Through legs appear on each board traversed. Unassigned includes unmatched endpoints${observedBasis?' and missing observations':''}. Division counts each dated run once.</p>
    <table><thead><tr><th>${observedBasis?'Observed':'Scheduled'}</th><th>Runs</th><th>No usable report</th><th>Matched</th><th>Lost</th><th>Gained</th><th>Recovered</th><th>Delay added</th></tr></thead><tbody>${summary}</tbody></table>
    <h3>${groupLabel(selected)} · Last completed interval per active train</h3>
    <p>Click a train to select it for history. Positive gain means faster running. Positive recovery means less delay. ✓ Duration matches a second timetable extraction.</p>
    <table><thead><tr><th>Train · origin date</th><th>Scheduled leg</th><th>Observed leg</th><th>End IST / status</th><th>TT</th><th>Actual</th><th>Gain</th><th>Recovery</th></tr></thead><tbody>${detail||'<tr><td colspan="8">No active runs.</td></tr>'}</tbody></table>
    <h3>Station detention · completed stops of these runs</h3>
    ${halts.length?`<table><thead><tr><th>Station</th><th>Train</th><th>Dep IST</th><th>TT</th><th>Actual</th><th>Excess</th></tr></thead><tbody>${stopRows}</tbody></table>`:'<p>No comparable stops. Check an individual live train report from the map.</p>'}`
  if($('pbody')._last!==content){$('pbody').innerHTML=content;$('pbody')._last=content}
}
let historyResult, historyRevision=0
function resetHistory(){
  historyRevision++
  historyResult=null
  $('hstation').hidden=true
  $('history').textContent=live?'Select a train and request its station delay history.':'Replay · history disabled'
  $('phistory').disabled=!live
}
for(const id of groupIds) $('pgroup').add(new Option(groupLabel(id),id))
$('open-perf').onclick=()=>{
  if(!data) return
  $('pgroup').value=$('section').value
  $('pnumber').value=selTrain
  resetHistory()
  $('perf').showModal()
  $('pbody').scrollTop=0
  drawPerformance()
}
$('pclose').onclick=()=>$('perf').close()
$('perf').onclose=resetHistory
$('pnumber').oninput=resetHistory
$('pbasis').onchange=$('pgroup').onchange=drawPerformance
$('pbody').onclick=e=>{
  const t=e.target.closest('button')
  if(!t) return
  if(t.hasAttribute('data-pgroup')) { $('pgroup').value=t.dataset.pgroup; drawPerformance() }
  if(t.dataset.openrun){
    $('perf').close()
    selectedDays.set(t.dataset.openrun,+t.dataset.oday)
    pickTrain(t.dataset.openrun)
  }
  if(t.dataset.htrain) {
    $('pnumber').value=t.dataset.htrain
    resetHistory()
    $('phistory').focus()
  }
}
function drawHistory(){
  const code=$('hstation').value, points=historyResult.series.get(code)
  const values=points.map(p=>p[1]), max=Math.max(1,...values)
  const mean=(values.reduce((a,b)=>a+b,0)/values.length).toFixed(1)
  const bins=[0,0,0,0]
  for(const v of values) bins[v===0?0:v<=10?1:v<=30?2:3]++
  const bars=points.map(([date,v])=>`<span tabindex="0" aria-label="${date} · ${v} minutes" title="${date} · ${v} min" style="height:${Math.max(4,100*v/max)}%;background:${v===0?'#62dcbf':v<=10?'#90caff':v<=30?'#ffcd76':'#ff8585'}"></span>`).join('')
  $('history').innerHTML=`<strong>${esc($('pnumber').value)} · ${esc(code)} · ${points.length} dates · Mean delay ${mean} min</strong>
    <p>Zero ${bins[0]} · 1–10 min ${bins[1]} · 11–30 min ${bins[2]} · Over 30 min ${bins[3]} · Peak ${Math.max(...values)} min</p>
    <div class="bars">${bars}</div><div class="pbar">${points[0][0]}<span>${points.at(-1)[0]}</span></div>
    <details><summary>Daily values · available samples only</summary>${points.map(([date,v])=>`<div>${date} · ${v} min</div>`).join('')}</details>`
}
$('hstation').onchange=drawHistory
$('phistory').onclick=async()=>{
  if(!live) return
  resetHistory()
  const n=$('pnumber').value, rev=historyRevision
  if(!data.trains[n]) { $('history').textContent='Select a mapped train number.';return }
  $('phistory').disabled=true
  $('history').textContent='Checking Loko · one month requested…'
  try {
    const result=await delayHistory(n)
    if(rev!==historyRevision || !live) return
    const codes=[...result.series.keys()].filter(c=>Object.hasOwn(data.stations,c))
    if(!codes.length) throw new Error('No matching station history')
    historyResult=result
    const select=$('hstation')
    select.replaceChildren(...codes.map(c=>new Option(c+' · '+data.stations[c][2],c)))
    select.value=codes.includes(selStation)?selStation:codes.includes('BRC')?'BRC':codes[0]
    select.hidden=false
    drawHistory()
  } catch(err) {
    if(rev===historyRevision) $('history').textContent=err.message
  } finally {
    if(rev===historyRevision) $('phistory').disabled=false
  }
}

// The supervisor panel uses all public legs, independent of the map filters.
// Providers are contacted only by an explicit request on the selected row.
function composition(n,day) {
  const local=data.trains[n]?.composition
  if(local) return local+' · timetable'
  if(!live) return '—'
  const listed=new Set()
  for(const feed of feeds.values()){
    if(!feed.events) continue
    for(const [key,r] of feed.events){
      if(r?.rake && !r.state && key.startsWith(n+'/'+day+'/') && r.stamp<=Date.now() && Date.now()-r.stamp<=1800000) listed.add(r.rake)
    }
  }
  if(listed.size>1) return 'Conflicting reports'
  return listed.size?[...listed][0]+' · Loko listing':'—'
}

const changes=new ScheduleChanges()
const attempts=new Map()
let feed=null, local=new Map(), feedStatus='', reading=false, cooldown=0
const template=document.createElement('button')
template.textContent='CSV template'
template.title='Scheduled events for the displayed IST date. Fill only actual_ist.'
const issues=document.createElement('details')
issues.hidden=true
if(!STATIC){
  $('su-feed').after(template)
  $('su-monitor').after(issues)
}
template.onclick=()=>{
  const {day}=istParts(simNow())
  const url=URL.createObjectURL(new Blob([movementTemplate(legs,day)],{type:'text/csv;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url
  link.download='BRC-movements-'+isoDate(day)+'.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function fileIssues(lines=[]){
  issues.hidden=!lines.length
  const summary=document.createElement('summary')
  summary.textContent=lines.length+' rejected rows · show first 20'
  const detail=document.createElement('div')
  detail.style.cssText='max-height:6em;overflow:auto;white-space:pre-line'
  detail.textContent=lines.slice(0,20).join('\n')
  issues.replaceChildren(summary,detail)
}
async function refreshFile(){
  if(!feed||reading||!live||!$('supervisor').open) return
  const source=feed
  reading=true
  try{
    const file=await source.getFile()
    if(file.size>5000000) throw Error('File too large')
    const text=await file.text()
    if(source!==feed) return
    if(/\.csv$/i.test(file.name)){
      const {reports,accepted,blank,rejected}=movementCSV(text,legs)
      local=reports
      fileIssues(rejected)
      feedStatus='CSV · '+accepted+' events · '+blank+' blank · '+rejected.length+' rejected · '+fmtTime(Date.now())
    }else{
      local=localReports(JSON.parse(text),Date.now())
      fileIssues()
      feedStatus='Local · '+local.size+' reports · read '+fmtTime(Date.now())
    }
  }catch(error){
    if(source===feed){
      local.clear()
      fileIssues()
      const reason=error.message==='Use the CSV template headings'?error.message:'Local file unavailable or invalid'
      feedStatus=reason+' · retry in 30s'
    }
  }finally{
    reading=false
    renderSupervisor()
  }
}
$('su-feed').hidden=STATIC||!window.showOpenFilePicker
$('su-feed').onclick=async()=>{
  if(feed){
    feed=null;local.clear();feedStatus='';fileIssues()
    $('su-feed').textContent='Local file'
    renderSupervisor()
    return
  }
  try{
    const files=await window.showOpenFilePicker({multiple:false,types:[{description:'Local reports',accept:{'application/json':['.json'],'text/csv':['.csv']}}]})
    feed=files[0]
    $('su-feed').textContent='Disconnect file'
    await refreshFile()
  }catch(e){if(e.name!=='AbortError') $('su-state').textContent='File access unavailable'}
}
setInterval(refreshFile,30000)
for(const name of ['online','offline']) window.addEventListener(name,renderSupervisor)
function monitorStatus(candidates,now){
  const button=$('su-next'), state=$('su-state')
  const candidate=nextCheck(candidates,now)
  const wait=Math.ceil((Math.max(cooldown,liveManager.backoffUntil)-now)/1000)
  const offline=!navigator.onLine
  state.textContent=!live?'Replay · checks off':feed?feedStatus:offline?'Offline · timetable only':
    wait>0?'Wait '+wait+'s':liveManager.lastSuccess?'Last lookup '+fmtTime(liveManager.lastSuccess):'On demand'
  button.hidden=!!feed||!live
  button.disabled=!candidate||offline||wait>0
  if(button.hidden || !candidate) delete button.dataset.query
  else button.dataset.query=candidate.key
  button.textContent=candidate?'Check '+candidate.n+' · '+(candidate.delay>0?'late':candidate.premium?'high speed':'next'):'No checks due'
  const log=$('su-log')
  const msg=changes.events.filter(e=>!selectedBoard||selectedBoard==='four'||e.board===selectedBoard).map(e=>fmtTime(e.at)+' '+groupLabel(e.board)+' · '+e.action+' '+e.n).join('   |   ')
  log.textContent=msg||'No scheduled list changes in the last 10 minutes'
}
$('su-next').onclick=()=>checkSupervisor($('su-next').dataset.query)
$('su-changes').onclick=()=>{
  $('su-log').hidden=!$('su-log').hidden
  $('su-changes').setAttribute('aria-expanded',String(!$('su-log').hidden))
}

// What the Supervisor shows for one train: where NTES last reported it, its delay now, when it is due at
// the end of the leg after using the EA/TR on the way, the EA/TR still in hand in the Division, and NLT.
const NLT_PILL={ok:['ok','On track'],amber:['amber','EA/TR low'],red:['red','Cannot NLT'],nlt:['done','NLT ✓'],lost:['red','Lost time'],waiting:['wait','Not judged']}
function supervisorFacts(n,l,day0,ms){
  const rep=live&&runMode==='now'&&NTES_API?currentReport(n):null
  let last=null
  if(live&&runMode==='now'&&NTES_API) for(const v of ntes.seen(n,day0)){
    const dep=v.actDep!=null, at=dep?v.actDep:v.actArr
    if(at==null||at>ms+60000) continue
    if(!last||at>last.at) last={code:v.code,at,kind:dep?'dep':'arr',delay:dep&&v.schDep!=null?Math.round((v.actDep-v.schDep)/60000):v.schArr!=null&&v.actArr!=null?Math.round((v.actArr-v.schArr)/60000):null}
  }
  const ev=kept(rep)&&!rep.cancelled?rep.latest:null
  if(ev&&!isForecast(ev)&&ev.at<=ms+60000&&(!last||ev.at>last.at)) last={code:ev.code,at:ev.at,kind:ev.event==='departed'?'dep':'arr',delay:ev.delay}
  const delay=ev&&Number.isFinite(ev.delay)?ev.delay:last?.delay??null
  const rows=trainTimeline(n), allow=allowances.get(n)
  const pts=rows.length?nltPoints(rows,data?.meta?.outside||[],data.trains[n]?.origin||null):null
  let at=last?rows.findIndex(r=>r.code===last.code):-1
  if(at<0&&pts) at=Math.max(pts.entry.index,0)
  const total=pts?allowanceBetween(rows,allow,pts.entry.index,pts.exit.index):0
  const left=pts?allowanceBetween(rows,allow,Math.max(at,pts.entry.index),pts.exit.index):0
  // Due at the leg's end: timetable there + delay now, less the EA/TR before it.
  const j=rows.findIndex((r,i)=>i>=Math.max(at,0)&&r.code===l[2])
  const tt=j>=0?rows[j].arr??rows[j].dep:null
  const ttMs=tt!=null?(tt-19800)*1000:((day0*DAY+l[4])-IST_OFFSET)*1000
  const expDelay=delay!=null&&j>=0?delayAhead(rows,allow,Math.max(at,0),Math.max(0,delay),j):delay!=null?Math.max(0,delay):null
  const nlt=nltFor(n)
  return {last,delay,next:l[2],ttMs,expMs:expDelay!=null?ttMs+expDelay*60000:null,expDelay,total,left,nlt,cancelled:!!rep?.cancelled}
}
function factCells(f,format,ms){
  const ago=f.last?Math.max(0,Math.round((ms-f.last.at)/60000)):null
  const lastText=f.cancelled?'Cancelled':f.last?`<b>${esc(f.last.code)}</b> ${f.last.kind} ${format(f.last.at)}<small class="${ago>60?'stale':''}">${ago<1?'now':ago<60?ago+' min ago':Math.floor(ago/60)+'h '+(ago%60)+'m ago'}</small>`:'<span class="muted">No report yet</span>'
  const delta=f.delay==null?'':f.delay<=0?'rt':f.delay<=10?'minor':f.delay<=30?'late':'severe'
  const nextText=`<b>${esc(f.next)}</b> ${format(f.ttMs)}${f.expMs!=null&&f.expDelay>0?' <span class="'+(f.expDelay<=10?'minor':f.expDelay<=30?'late':'severe')+'">→ ~'+format(f.expMs)+'</span>':f.expMs!=null?' <span class="rt">RT</span>':''}`
  const eatr=f.total?`<b>${f.left}</b><small>of ${f.total} min</small>`:'<span class="muted">—</span>'
  const st=f.nlt?.status, [cls,word]=NLT_PILL[st]||['wait','—']
  const tip=!f.nlt?'Division NLT not judged':st==='waiting'?f.nlt.reason||'Not judged yet':f.nlt.inHand!=null?`Received ${lateHM(f.nlt.entryDelay)} at ${f.nlt.entry.code} · ${f.nlt.inHand} min in hand before ${f.nlt.exit.code}`:f.nlt.lost!=null?`Received ${lateHM(f.nlt.entryDelay)} · handed over ${lateHM(Math.max(0,f.nlt.exitDelay))} at ${f.nlt.exit.code}`:''
  const hand=f.nlt?.inHand!=null?`<small>${f.nlt.inHand>=0?f.nlt.inHand+' in hand':(-f.nlt.inHand)+' short'}</small>`:''
  return {last:lastText,delta,signed:f.delay==null?'—':lateHM(f.delay),next:nextText,eatr,nlt:`<span class="pill ${cls}" title="${esc(tip)}">${word}</span>${hand}`}
}

// A dated service can span boards. The division count is taken before projection.
function fourBoards(buckets,dir){
  return MONITORING_GROUPS.map(g=>{
    const byDir=Object.entries(buckets).map(([d,rows])=>[d,rows.filter(r=>r.groups.includes(g.id)).sort((a,b)=>a.start-b.start)])
    const all=byDir.flatMap(([,rows])=>rows)
    const lists=byDir.map(([d,rows])=>{
      if((dir && d!==dir)||(!dir && !rows.length && d==='UNASSIGNED')) return ''
      const name=d==='UNASSIGNED'?'Unassigned':d
      return `<div class="direction-band" data-dir="${d}" style="flex-grow:${rows.length?Math.min(rows.length,6):0}">
        <div class="dir-label">${name} · ${rows.length}</div>
        ${rows.length?`<div class="board-scroll" tabindex="0" aria-label="${g.name} ${name}" data-scroll="${g.id}-${d}">${rows.map(r=>r.compact).join('')}</div>`:''}</div>`
    }).join('')
    return `<article class="board-panel" data-panel="${g.id}">
      <div class="board-title"><button data-focus="${g.id}" title="${esc(g.description)} · Open full board"><span class="board-code">${g.name.split(" ")[0]}</span> Board ›</button>
        <span>${all.length} scheduled · ${all.filter(r=>r.reported).length} reported · ${boardRT(all)}</span></div>
      <div class="board-cols board-labels"><span>Train</span><span>Leg · TT end</span><span>Last reported</span><span>Δ now</span><span title="End of the leg: timetable, and expected after using the EA/TR on the way">Next · expected</span><span title="Engineering allowance + traffic recovery still available before the train leaves the Division">EA/TR left</span><span title="Division punctuality: not losing time between receipt and hand-over">NLT</span></div>
      ${lists}</article>`
  }).join('')
}

function compactTrain({l,key,color,label,format,day0,groups,facts,ms}){
  const leg=l[1]+'→'+l[2]
  const plan=format(((day0*DAY+l[4])-IST_OFFSET)*1000)
  const c=factCells(facts,format,ms)
  const detail=label+' · '+leg+' · '+groupText(groups)
  return `<div class="board-cols board-run">
    <button data-sel="${esc(key)}" style="background:${color}" title="${esc(detail)}">${esc(l[0])}</button>
    <span title="${esc(detail)}">${esc(leg)} ${plan}</span>
    <span class="su-last">${c.last}</span>
    <strong class="${c.delta}">${c.signed}</strong>
    <span>${c.next}</span>
    <span class="su-eatr">${c.eatr}</span>
    <span class="su-nlt">${c.nlt}</span></div>`
}

// Round the viewport down to complete rows when the direction list overflows.
const bandSize=new ResizeObserver(entries=>{
  for(const {target} of entries){
    const pane=target.querySelector('.board-scroll')
    if(!pane || !target.isConnected) continue
    const space=target.clientHeight-target.firstElementChild.offsetHeight
    const rows=[...pane.children]
    const last=rows.filter(r=>r.offsetTop+r.offsetHeight<=space+1).at(-1)
    pane.style.maxHeight=last?Math.min(space,last.offsetTop+last.offsetHeight)+'px':''
    target.firstElementChild.classList.toggle('more',pane.scrollHeight>pane.clientHeight+1)
  }
})

// Page long lists without requesting reports or disturbing keyboard navigation.
function advanceLists(){
  if(!$('supervisor').open || selectedBoard!=='four' || !$('su-cycle').checked) return
  for(const pane of $('su-body').querySelectorAll('.board-scroll')){
    if(pane.matches(':hover,:focus-within') || pane.scrollHeight<=pane.clientHeight) continue
    const bottom=pane.scrollTop+pane.clientHeight
    const next=[...pane.children].find(row=>row.offsetTop+row.offsetHeight>bottom+1)
    pane.scrollTop=next && next.offsetTop>pane.scrollTop && bottom<pane.scrollHeight-1 ? next.offsetTop : 0
  }
}
setInterval(advanceLists,12000)
let selectedBoard=''
const suEntries=new Map()
function renderSupervisor(){
  if(!$('supervisor').open) return
  const ms=simNow(), {day,tod}=istParts(ms)
  $('su-clock').textContent=(live?'Current':'Replay')+' · '+fmtDate(ms)+' · '+fmtTime(ms)+' IST'
  const dir=$('su-dir').value, kind=$('su-class').value
  const grid=selectedBoard==='four'
  const buckets={UP:[],DOWN:[],UNASSIGNED:[]}
  let count=0, covered=0, through=0
  const membership=new Map(), candidates=[]
  suEntries.clear()
  for(const l of legs){
    if(outsideLeg(l)) continue
    const run=liveMode()?delayedState(l,ms,ntesShift(l[0])):legState(l,day,tod)
    if(!run) continue
    const n=l[0], cls=trainClass(data.trains[n])
    const day0=run.originDay, key=reportKey(n,day0,PROVIDER,l[13])
    const e=live && (feed?local:liveReports).get(key)
    let report=e?.report && ageReport(e.report)
    const fromFeed=!feed && feedReport(n,day0)
    if(fromFeed && (!report || fromFeed.stamp>report.stamp)) report=fromFeed
    const info=runningInfo(l,report)
    const {direction,groups}=info
    for(const board of groups) membership.set(key+'/'+board,{board,n})
    if((dir && dir!==direction) || (kind && cls!==kind) || (!grid && selectedBoard && !groups.includes(selectedBoard))) continue
    if(suEntries.has(key)) continue
    suEntries.set(key,{n,day:day0,variant:l[13]})
    count++
    if(groups.length>1) through++
    const reason=!live?'Replay':e?.status==='loading'?'Checking…':e?.status==='error'?e.error:
      !report?'No report':report.old||report.stamp>ms?'Stale':report.cancelled?'Cancelled':report.diverted?'Diverted':!report.latest||report.eta?'No actual':report.latest.at>ms||ms-report.latest.at>1800000?'Old event':''
    const event=!reason && report.latest
    const dep=event?.event==='departed'
    const matching=event?report.rows.filter(r=>r.code===event.code && (dep?r.dep:r.arr)===event.at):[]
    let scheduled=matching.length===1?(dep?matching[0].schDep:matching[0].schArr):null
    const diff=scheduled?Math.round((event.at-scheduled)/60000):isForecast(event)&&Number.isFinite(event.delay)?event.delay:null
    const actualAt=isForecast(event)?null:event?.at
    // Near a station: timetable time there + running delay, shown as ~HH:MM.
    let estimateAt=null
    if(isForecast(event)){
      const est=estimateFrom(n,report), row=est?.rows[est.at], s=row && (est.atNext || event.event==='expected' ? row.arr ?? row.dep : row.dep ?? row.arr)
      if(s!=null){ scheduled=(s-19800)*1000; estimateAt=scheduled+est.delayAt(s)*60000 }
    }
    candidates.push({n,key,premium:cls==='premium',delay:diff??(report?.old?report.latest?.delay:null),
      tried:attempts.get(key)||e?.at,blocked:e?.status==='loading'||(report&&!report.old&&(report.cancelled||report.diverted))})
    const signed=diff==null?'—':lateHM(diff)
    const format=t=>{
      if(!t) return '—'
      const offset=istParts(t).day-day
      return fmtTime(t).slice(0,5)+(offset?' ('+(offset>0?'+':'')+offset+'d)':'')
    }
    const [color,label]=classes[cls]
    const facts=supervisorFacts(n,l,day0,ms)
    if(facts.last) covered++
    if(grid){
      const compact=compactTrain({l,key,color,label,format,day0,groups,facts,ms})
      buckets[direction].push({compact,groups,diff:facts.delay,reported:!!facts.last,start:day0*DAY+l[3]})
      continue
    }
    const c=factCells(facts,format,ms)
    const formation=composition(n,day0)
    const body=`<tr><td><button data-sel="${esc(key)}" style="background:${color}" title="${esc(label)}">${esc(n)}</button>
      <small>${esc(data.trains[n]?.name||label)}</small></td>
      <td>${esc(l[1])} → ${esc(l[2])}<small>${hms(l[3]).slice(0,5)}–${hms(l[4]).slice(0,5)} · ${groupText(groups)}</small><small>${lineLabel(info)}</small></td>
      <td class="su-last">${c.last}</td><td><strong class="${c.delta}">${c.signed}</strong></td><td>${c.next}</td>
      <td class="su-eatr">${c.eatr}</td><td class="su-nlt">${c.nlt}</td>
      <td class="formation">${formation==='—'?'—':'<details><summary>View</summary>'+esc(formation)+'</details>'}</td></tr>`
    buckets[direction].push({body,start:day0*DAY+l[3]})
  }
  changes.update(membership,ms)
  monitorStatus(candidates,Date.now())
  $('su-coverage').textContent=count+' scheduled · '+covered+' reported by NTES · '+through+' spanning boards'
  const html=grid?fourBoards(buckets,dir):Object.entries(buckets).map(([name,rows])=>{
    if((dir && dir!==name) || (!dir && !rows.length && name==='UNASSIGNED')) return ''
    return `<section data-dir="${name}"><h3>${name==='UNASSIGNED'?'Direction unassigned':name} · ${rows.length}</h3>
      ${rows.length?`<table><thead><tr><th>Train</th><th>Scheduled leg</th><th>Last reported</th><th>Δ now</th><th>Next · expected</th><th>EA/TR left</th><th>NLT</th><th>Coaches</th></tr></thead><tbody>${rows.sort((a,b)=>a.start-b.start).map(x=>x.body).join('')}</tbody></table>`:'<p>No active trains for this selection.</p>'}</section>`
  }).join('')
  const box=$('su-body')
  if(box._last!==html){
    const panes=()=>box.querySelectorAll('section,[data-scroll]')
    const scroll=new Map([...panes()].map(el=>[el.dataset.scroll||el.dataset.dir,el.scrollTop]))
    const expanded=new Set([...box.querySelectorAll('details[open]')].map(el=>el.closest('tr').querySelector('[data-sel]').dataset.sel))
    const prior=new Map([...box.querySelectorAll('.board-run')].map(r=>[r.querySelector('[data-sel]').dataset.sel,r.textContent]))
    bandSize.disconnect()
    box.innerHTML=html
    for(const band of box.querySelectorAll('.direction-band')) bandSize.observe(band)
    if(prior.size) for(const row of box.querySelectorAll('.board-run')){
      const key=row.querySelector('[data-sel]').dataset.sel
      if(prior.get(key)!==row.textContent) row.classList.add('updated')
    }
    box._last=html
    for(const el of box.querySelectorAll('details')) el.open=expanded.has(el.closest('tr').querySelector('[data-sel]').dataset.sel)
    for(const el of panes()) el.scrollTop=scroll.get(el.dataset.scroll||el.dataset.dir)||0
  }
}
$('su-tabs').innerHTML='<button data-board="four">Four boards</button><button data-board="">Division</button>'+MONITORING_GROUPS.map(g=>`<button data-board="${g.id}" title="${esc(g.description)}">${g.name}</button>`).join('')
for(const key of ['premium','express','local']){
  const [color,label]=classes[key]
  $('su-class').add(new Option(label,key))
  $('su-key').innerHTML+='<span style="color:'+color+'">● '+label+'</span> '
}
function switchBoard(id){
  selectedBoard=id
  $('su-body').classList.toggle('four',id==='four')
  $('su-body').classList.toggle('entering',id==='four')
  if(id==='four') setTimeout(()=>$('su-body').classList.remove('entering'),450)
  $('supervisor').classList.toggle('board-view',id==='four')
  for(const b of $('su-tabs').children) b.setAttribute('aria-pressed',String(id===b.dataset.board))
  $('su-tabs').setAttribute('data-title',MONITORING_GROUPS.find(g=>g.id===id)?.description||'All boards')
  $('su-body').scrollTop=0
  for(const el of $('su-body').querySelectorAll('section,[data-scroll]')) el.scrollTop=0
  renderSupervisor()
}
function openSupervisor(board){
  if(!data) return
  $('su-dir').value=$('direction').value
  $('su-class').value=$('category').value
  $('supervisor').showModal()
  if(feed) refreshFile()
  switchBoard(board)
}
$('open-supervisor').onclick=()=>openSupervisor($('section').value)
$('open-four').onclick=()=>openSupervisor('four')
async function toggleFull(){
  try{
    if(document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{
    const btn=$('supervisor').open?$('su-full'):$('full')
    btn.textContent='Use browser full screen'
  }
}
$('su-full').onclick=toggleFull
document.addEventListener('fullscreenchange',()=>{$('su-full').textContent=document.fullscreenElement?'Exit full screen':'Full screen'})
$('su-close').onclick=()=>$('supervisor').close()
$('su-tabs').onclick=e=>{if(e.target.hasAttribute('data-board')) switchBoard(e.target.dataset.board)}
$('su-dir').onchange=$('su-class').onchange=renderSupervisor
$('su-body').onclick=async e=>{
  const board=e.target.closest('[data-focus]')
  if(board) return switchBoard(board.dataset.focus)
  const {sel,query}=e.target.dataset
  const x=suEntries.get(sel||query)
  if(!x) return
  if(sel){
    $('supervisor').close()
    selectedDays.set(x.n,x.day)
    pickTrain(x.n)
    return
  }
  return checkSupervisor(query)
}
async function checkSupervisor(query){
  const x=suEntries.get(query)
  if(!x||!live||feed) return
  if(!navigator.onLine){$('su-state').textContent='Offline · timetable only';return}
  if(Date.now()<Math.max(cooldown,liveManager.backoffUntil)) return
  cooldown=Date.now()+3000
  attempts.set(query,Date.now())
  if(attempts.size>500) attempts.delete(attempts.keys().next().value)
  const prior=liveReports.get(query)
  const entry={key:query,day:x.day,status:'loading',auto:'dated supervisor row'}
  liveReports.set(query,entry)
  if(liveReports.size>60) liveReports.delete(liveReports.keys().next().value)
  renderSupervisor()
  const result=await liveManager.request(x.n,x.day,x.variant)
  if(liveReports.get(query)!==entry) return
  if(!live) {liveReports.delete(query);return}
  if(result.unavailable && prior?.report) liveReports.set(query,{...prior,failed:true})
  else if(result.unavailable) Object.assign(entry,{status:'error',error:result.reason})
  else Object.assign(entry,{status:'ok',report:result.report,cached:result.cached})
  frame(true)
}
