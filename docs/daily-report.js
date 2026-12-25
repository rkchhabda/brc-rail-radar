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
    let t = byTrain.get(r.n)
    if (!t) {
      t = { n: r.n, start: r.start, name: r.name, cat: r.cat, group: r.group,
        direction: r.direction, rows: [] }
      byTrain.set(r.n, t)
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
  out.sort((a, b) => b.divisionNet - a.divisionNet || a.n.localeCompare(b.n))
  return out.slice(0, limit)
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

  return { date, provisional, source, licence, attribution, files, builtAt, runs,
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
  // Excel keeps leading zeros only with an ="..." formula; plain quoting does not.
  const trainCell = n => '="' + String(n) + '"'

  const lines = []
  lines.push('Train,Start,Name,Category,Group,Direction,Board,Lost,Made up,Net,Basis,In top 10 division losers,Exit kind,Exit delay,Start kind,Start delay')
  for (const r of lossList || []) {
    const key = `${r.n}|${r.start}`
    const ex = exitBy.get(key), st = startBy.get(key)
    lines.push([
      trainCell(r.n), esc(r.start), esc(r.name), esc(r.cat), esc(r.group),
      esc(r.direction === 'UNASSIGNED' ? '–' : r.direction), esc(r.board),
      num(r.lost), num(r.made), num(r.net), esc(BASIS_LABEL[r.basis] || r.basis),
      top10.has(key) ? 'Yes' : 'No',
      esc(ex ? ex.kind : ''), num(ex ? ex.delay : null),
      esc(st ? st.kind : ''), num(st ? st.delay : null)
    ].join(','))
  }
  // UTF-8 BOM so Excel opens it as UTF-8; train numbers are ="..." formulas so leading zeros survive.
  return '\uFEFF' + lines.join('\n') + '\n'
}

// Re-export the pure building blocks so consumers can cross-check figures against the Yesterday view.
export { yesterdayEntries, bandTable, punctuality, punctualityEntries, boardLoss, boardTable, context, topLostTrains as topDivisionLosers }

// ================================================================================
// Page view: #report=YYYY-MM-DD (self-initialising, no changes to app.js / app.css)
// Opened by the "Daily report" button in the Yesterday view; Back returns to the map.
// ================================================================================

const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

let reportDate = null
let reportView = null
let lastReportCSV = null

const REPORT_CSS = `
/* ---------------------------------------------------------------- Daily report view (officers' PC) */
#report-view{position:fixed;inset:0;overflow:auto;background:#fff;color:#111;z-index:60;display:none;padding:1rem 1.5rem}
body.report-open #banner,body.report-open header,body.report-open footer,body.report-open nav,body.report-open main,body.report-open #right-panel{display:none !important}
body.report-open #report-view{display:block}
.report-head{border-bottom:2px solid #111;padding-bottom:.6rem;margin-bottom:1rem}
.report-head h1{font-size:1.5rem;margin:0 0 .2rem}
.report-head .actions{margin-top:.6rem}
.report-head .tag{background:#d9534f;color:#fff;padding:.05rem .4rem;border-radius:3px;font-size:.85rem;margin-left:.5rem}
.report-head p{margin:.25rem 0 0;color:#444;font-size:.9rem}
.report-body{max-width:940px;margin:0 auto}
.report-actions{margin-top:1.5rem;display:flex;gap:.5rem;flex-wrap:wrap}
.report-actions button{background:#111;color:#fff;border:1px solid #111;padding:.45rem .9rem;border-radius:4px;font:inherit;cursor:pointer}
.report-actions button:hover{background:#333}

@media print{
  body{background:#fff !important;color:#111}
  body.report-open #banner,body.report-open header,body.report-open footer,body.report-open nav,body.report-open main,body.report-open #right-panel{display:none !important}
  body.report-open #report-view{display:block !important;position:static !important;inset:auto !important;overflow:visible !important;padding:0 !important}
  #report-view{display:block !important}
  .report-actions{display:none !important}
  .report-head .tag{background:#d9534f !important;-webkit-print-color-adjust:exact;color:#fff}
  @page{size:A4 portrait;margin:14mm}
  .report-body h2{border-bottom-color:#999}
  .report-body .r-table{font-size:11px}
  .report-body .r-table th{background:#e8e8e8 !important;-webkit-print-color-adjust:exact}
}

@media (max-width:760px){#report-view{padding:.75rem}.report-body h2{font-size:1rem}}
`

function injectStyles() {
  const el = document.createElement('style')
  el.textContent = REPORT_CSS
  document.head.appendChild(el)
}

function injectReportView() {
  if (reportView) return reportView
  const el = document.createElement('section')
  el.id = 'report-view'
  el.setAttribute('aria-label', 'Daily division report')
  el.innerHTML = `
<div class="report-head">
  <h1>Daily division report <span id="report-date"></span><span id="report-provisional" class="tag">PROVISIONAL</span></h1>
  <p id="report-source"></p>
  <div class="actions">
    <button id="report-back" type="button">Back to map</button>
    <button id="report-print" type="button">Print</button>
    <button id="report-csv" type="button">CSV</button>
  </div>
</div>
<div class="report-body">
  <h2>Division summary</h2>
  <table class="r-table"><thead><tr><th></th><th>Right time</th><th>Detail</th></tr></thead><tbody id="r-division-summary"></tbody></table>
  <h2>Punctuality by board</h2>
  <table class="r-table"><thead><tr><th>Board</th><th class="num">TR</th><th class="num">1–10</th><th class="num">11–30</th><th class="num">&gt;30</th><th class="num">NR</th><th class="num">Total</th><th class="num">Valid</th><th class="num">RT %</th></tr></thead><tbody id="r-band-table"></tbody></table>
  <h2>Time lost by board</h2>
  <table class="r-table"><thead><tr><th>Board</th><th class="num">Trains</th><th class="num">Lost</th><th class="num">Made up</th><th class="num">Net</th><th class="num">5+ trains</th><th class="num">Est. split</th><th class="num">Boundary</th><th class="num">Not attributed</th></tr></thead><tbody id="r-loss-table"></tbody></table>
  <h2>Top division losers</h2>
  <div id="r-top-table"></div>
  <h2>By colour group</h2>
  <table class="r-table"><thead><tr><th>Group</th><th>Exit RT</th><th>Right-time start</th></tr></thead><tbody id="r-group-table"></tbody></table>
  <h2>Notes</h2>
  <ul id="r-footnotes"></ul>
</div>
`
  document.body.appendChild(el)
  reportView = el
  return el
}

function $(id) { return document.getElementById(id) }

function fmtHeadDate(date) {
  if (!date) return '—'
  const ms = Date.parse(date + 'T12:00:00+05:30')
  return Number.isFinite(ms) ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(ms) : date
}

function addDailyReportButton() {
  const container = $('exit-lines')
  if (!container || container.querySelector('#open-report')) return
  const btn = document.createElement('button')
  btn.id = 'open-report'
  btn.type = 'button'
  btn.className = 'y-pick'
  btn.textContent = 'Daily report'
  container.appendChild(btn)
}

function openReport(date) {
  reportDate = date
  location.hash = '#report=' + date
  showReport(date)
}

function closeReport() {
  reportDate = null
  document.body.classList.remove('report-open')
  if (location.hash.startsWith('#report=')) history.pushState('', document.title, window.location.pathname + window.location.search)
}

async function loadReportData(date) {
  const [repRes, exitRes, boardRes] = await Promise.all([
    fetch('actuals/' + date + '.json', { cache: 'no-store' }),
    fetch('exit-distances.json', { cache: 'no-store' }),
    fetch('board-distances.json', { cache: 'no-store' })
  ])
  if (!repRes.ok) throw Error('report')
  const report = await repRes.json()
  const exitDistances = exitRes.ok ? await exitRes.json() : { failed: true }
  const boardDistances = boardRes.ok ? await boardRes.json() : { failed: true }
  const entriesList = yesterdayEntries(report)
  const punctList = punctualityEntries(report, exitDistances.failed ? {} : exitDistances)
  const lossList = boardLoss(report, context(boardDistances.failed ? {} : boardDistances, exitDistances.failed ? {} : exitDistances))
  return { report, entriesList, punctList, lossList, d: buildDailyReport(report, entriesList, punctList, lossList) }
}

function renderReport(d) {
  const pct = (right, valid) => valid ? (100 * right / valid).toFixed(1) + '%' : '—'

  $('report-date').textContent = fmtHeadDate(d.date)
  const prov = $('report-provisional')
  prov.toggleAttribute('hidden', !d.provisional)
  $('report-source').textContent = d.source + ' ┬╖ ' + d.attribution + ' (' + d.licence + ') ┬╖ built ' + d.builtAt + ' ┬╖ ' + d.runs + ' trains'

  const sumRows = [
    ['Exit RT', d.exit.right + '/' + d.exit.valid + ' ' + pct(d.exit.right, d.exit.valid),
      'measured ' + d.exit.measured.right + '/' + d.exit.measured.valid + ' ┬╖ estimated ' + d.exit.estimated.right + '/' + d.exit.estimated.valid + ' ┬╖ not counted ' + d.exit.notCounted],
    ['Right-time start', d.start.right + '/' + d.start.valid + ' ' + pct(d.start.right, d.start.valid),
      d.start.noReport ? '┬╖ no report ' + d.start.noReport : '']
  ]
  $('r-division-summary').innerHTML = sumRows.map(([m, r, det]) => '<tr><td>' + escHtml(m) + '</td><td>' + escHtml(r) + '</td><td>' + escHtml(det) + '</td></tr>').join('')

  $('r-band-table').innerHTML = d.boardBands.concat({ id: 'division', name: 'DIVISION', ...d.divisionRow }).map(b => {
    const valid = b.valid
    return '<tr><td>' + escHtml(b.name) + '</td><td class="num">' + b.TR + '</td><td class="num">' + b['1–10'] + '</td><td class="num">' + b['11–30'] + '</td>' +
      '<td class="num">' + b['>30'] + '</td><td class="num">' + b.NR + '</td><td class="num">' + b.total + '</td><td class="num">' + valid + '</td><td class="num">' + pct(b.TR, valid) + '</td></tr>'
  }).join('')

  $('r-loss-table').innerHTML = d.lossBoards.map(b => '<tr><td>' + escHtml(b.name) + '</td><td class="num">' + b.trains + '</td><td class="num">' + f1(b.lost) + '</td>' +
    '<td class="num">' + f1(b.made) + '</td><td class="num">' + fNet(b.net) + '</td><td class="num">' + b.losing + '</td>' +
    '<td class="num">' + (b.estimatedShare === null ? '—' : Math.round(100 * b.estimatedShare) + '%') + '</td>' +
    '<td class="num">' + fNet(b.boundary) + '</td><td class="num">' + fNet(b.notAttributed) + '</td></tr>').join('') +
    '<tr style="font-weight:700"><td>DIVISION</td><td class="num">' + d.divisionLoss.trains + '</td><td class="num">' + f1(d.divisionLoss.lost) + '</td>' +
    '<td class="num">' + f1(d.divisionLoss.made) + '</td><td class="num">' + fNet(d.divisionLoss.net) + '</td><td class="num">' + d.divisionLoss.losing + '</td>' +
    '<td class="num">' + (d.divisionLoss.estimatedShare === null ? '—' : Math.round(100 * d.divisionLoss.estimatedShare) + '%') + '</td>' +
    '<td class="num">' + fNet(d.divisionLoss.boundary) + '</td><td class="num">' + fNet(d.divisionLoss.notAttributed) + '</td></tr>'

  const topBox = $('r-top-table')
  if (!d.top.length) topBox.innerHTML = '<p>No trains lost net time in the division.</p>'
  else topBox.innerHTML = '<table class="r-table"><thead><tr><th>Train</th><th>Name</th><th>Division net</th><th>Board where lost most</th><th>Board net</th></tr></thead><tbody>' +
    d.top.map(t => '<tr><td>' + escHtml(t.n) + '</td><td>' + escHtml(t.name) + '</td><td class="num">' + fNet(t.divisionNet) + '</td><td>' + escHtml(t.lostBoard) + '</td><td class="num">' + fNet(t.lostBoardNet) + '</td></tr>').join('') + '</tbody></table>'

  $('r-group-table').innerHTML = d.groupResults.map(g => {
    const e = g.exit, s = g.start
    return '<tr><td>' + escHtml(g.label) + '</td><td>' + e.right + '/' + e.valid + ' ' + pct(e.right, e.valid) + '</td><td>' + s.right + '/' + s.valid + ' ' + pct(s.right, s.valid) + '</td></tr>'
  }).join('')

  $('r-footnotes').innerHTML = d.footnotes.map(f => '<li>' + escHtml(f) + '</li>').join('')
}

async function showReport(date) {
  injectStyles()
  injectReportView()
  addDailyReportButton()
  document.body.classList.add('report-open')
  reportDate = date
  location.hash = '#report=' + date
  let data
  try {
    data = await loadReportData(date)
    renderReport(data.d)
    lastReportCSV = buildDailyReportCSV(data.report, data.entriesList, data.punctList, data.lossList)
  } catch (e) {
    reportView.querySelector('.report-body').innerHTML = '<p>Daily records could not be loaded.</p>'
    lastReportCSV = null
  }
}
function downloadReportCSV() {
  if (!lastReportCSV) return
  const url = URL.createObjectURL(new Blob([lastReportCSV], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'BRC-daily-report-' + (reportDate || 'report') + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function initReportView() {
  addDailyReportButton()
  document.addEventListener('click', e => {
    if (e.target.id === 'open-report') {
      const date = $('run-date') ? $('run-date').value : ''
      if (date) openReport(date)
    }
    if (e.target.id === 'report-back') { e.preventDefault(); closeReport() }
    if (e.target.id === 'report-print') { e.preventDefault(); window.print() }
    if (e.target.id === 'report-csv') { e.preventDefault(); downloadReportCSV() }
  }, { capture: true })

  const go = () => {
    const m = location.hash.match(/^#report=(\d{4}-\d{2}-\d{2})$/)
    if (m) { showReport(m[1]); return }
    if (document.body.classList.contains('report-open')) closeReport()
  }
  go()
  window.addEventListener('hashchange', go)
}

// Browser-only: wire the Yesterday-view button, hash routing and Print/CSV actions.
// In Node (tests) document is undefined, so this is skipped and only the pure
// report builders are exercised.
if (typeof document !== 'undefined') initReportView()
