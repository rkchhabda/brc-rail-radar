import {
  ANCHOR_STATIONS, STATION_NAMES, STATION_KEY, THEME_KEY,
  apiBase, classifyDelay, effectiveTimes, istWeekdayBit,
  filterStationBoard, filterApproaching, lookupTrains,
  buildStationCatalog, filterCatalog, buildStationSchedule,
  projectWaysideBoard, nearestAnchors,
  saveCache, loadCache, formatIstHHMM, formatAge,
} from './sm-core.js'

const POLL_MS = 60_000
const TIMEOUT_MS = 18_000
const API_BASE = apiBase(location.search)

const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

let snapshot = null
let catalog = ANCHOR_STATIONS.map(code => ({
  code,
  name: STATION_NAMES[code] || code,
  section: 'Major / Live Board',
  isAnchor: true,
}))

let myStation = localStorage.getItem(STATION_KEY) || null
let theme = localStorage.getItem(THEME_KEY) === 'daylight' ? 'daylight' : 'dark'
let boardFilter = 'all'
let adjFilter = 'ALL'
let trains = []
let lastSync = 0
let cacheSavedAt = 0
let sourceState = 'loading'
let pollTimer = null
let fetching = false
const scheduleCache = new Map()

const isAnchorStation = code => ANCHOR_STATIONS.includes(code)

function applyTheme(next) {
  theme = next === 'daylight' ? 'daylight' : 'dark'
  document.documentElement.setAttribute('data-theme', theme)
  localStorage.setItem(THEME_KEY, theme)
  const meta = $('theme-color-meta')
  if (meta) meta.setAttribute('content', theme === 'daylight' ? '#f8fafc' : '#000000')
  const btn = $('btn-theme')
  if (btn) btn.textContent = theme === 'daylight' ? '☾' : '☀'
}

function getWaysideSchedule(code) {
  if (!snapshot) return []
  const wbit = istWeekdayBit()
  const key = `${code}:${wbit}`
  if (!scheduleCache.has(key)) {
    scheduleCache.set(key, buildStationSchedule(snapshot, code, wbit))
  }
  return scheduleCache.get(key)
}

function renderCard(t, { showStation = false, wayside = false } = {}) {
  const delay = classifyDelay(t)
  const tm = effectiveTimes(t)
  const pf = t.platform ? `<span class="pf-badge">PF ${esc(t.platform)}</span>` : ''
  const stn = showStation && t.lastStation ? `<span class="stn-badge">${wayside ? 'via ' : ''}${esc(t.lastStation)}</span>` : ''
  const modeBadge = wayside
    ? `<span class="mode-badge ${t.boardMode === 'projected' ? 'projected' : 'schedule'}">${t.boardMode === 'projected' ? 'Live (Projected)' : 'Schedule Only'}</span>`
    : ''
  const stopPassBadge = wayside
    ? `<span class="mode-badge ${t.isPass ? 'pass' : 'stop'}">${t.isPass ? 'Passing' : 'Stopping'}</span>`
    : ''
  const statusLabel = wayside && t.boardMode === 'schedule' ? 'Scheduled' : (t.status || 'Unknown')

  return `<article class="train-card">
    <div class="card-top">
      <div class="train-id">
        <span class="train-num">${esc(t.trainNumber)}</span>
        <span class="train-name">${esc(t.trainName || '')}</span>
      </div>
      <span class="delay-pill ${delay.kind}">${esc(delay.label)}</span>
    </div>
    <div class="card-times">
      <div class="time-col">
        <div class="time-label">Arr (STA / ETA)</div>
        <div class="time-main">${esc(tm.arrDisplay)}</div>
        <div class="time-sub">STA ${esc(tm.sta || '—')}</div>
      </div>
      <div class="time-col">
        <div class="time-label">Dep (STD / ETD)</div>
        <div class="time-main">${esc(tm.depDisplay)}</div>
        <div class="time-sub">STD ${esc(tm.std || '—')}</div>
      </div>
    </div>
    <div class="card-bottom">
      <div class="badges">${modeBadge}${stopPassBadge}${stn}${pf}</div>
      <span class="status-text">${esc(statusLabel)}</span>
    </div>
  </article>`
}

function renderFreshness() {
  const el = $('freshness')
  const txt = $('freshness-text')
  el.className = `freshness ${sourceState}`
  if (sourceState === 'live') {
    txt.textContent = `Live · ${formatIstHHMM(lastSync || Date.now())} · ${trains.length} trains`
  } else if (sourceState === 'cached') {
    txt.textContent = `Cached · ${formatAge(cacheSavedAt)} · ${trains.length} trains`
  } else if (!API_BASE) {
    txt.textContent = 'Offline mode (?api=off)'
  } else {
    txt.textContent = trains.length ? `Offline · cached ${formatAge(cacheSavedAt)}` : 'Offline'
  }
}

function renderBoardChips(anchor) {
  const chips = anchor
    ? [
        { id: 'all', label: 'All' },
        { id: 'expected', label: 'Expected' },
        { id: 'delayed', label: 'Delayed' },
        { id: 'done', label: 'Arrived/Dept' },
      ]
    : [
        { id: 'all', label: 'All' },
        { id: 'stopping', label: 'Stopping' },
        { id: 'passing', label: 'Passing' },
        { id: 'delayed', label: 'Delayed' },
      ]

  if (!chips.some(c => c.id === boardFilter)) boardFilter = 'all'
  $('board-chips').innerHTML = chips.map(c =>
    `<button type="button" class="chip${boardFilter === c.id ? ' active' : ''}" data-filter="${c.id}">${c.label}</button>`
  ).join('')
}

function renderBoard() {
  const container = $('board-list')
  const note = $('board-mode-note')
  if (!myStation) {
    note.hidden = true
    container.innerHTML = '<div class="empty-state">Select your station to view live or projected trains.</div>'
    return
  }

  const anchor = isAnchorStation(myStation)
  renderBoardChips(anchor)

  if (anchor) {
    note.hidden = true
    const list = filterStationBoard(trains, myStation, boardFilter)
    if (!list.length) {
      container.innerHTML = `<div class="empty-state">No ${boardFilter === 'all' ? '' : esc(boardFilter) + ' '}trains on <b>${esc(myStation)}</b> right now.</div>`
      return
    }
    container.innerHTML = list.map(t => renderCard(t, { showStation: false, wayside: false })).join('')
    return
  }

  // Wayside / branch station: anchor-projected live board from snapshot schedule
  const info = catalog.find(s => s.code === myStation)
  note.hidden = false
  note.textContent = snapshot
    ? `${info?.name || myStation} (${info?.section || 'BRC'}) · Projected from live anchor delays`
    : 'Loading division schedule for projected timings…'

  if (!snapshot) {
    container.innerHTML = '<div class="empty-state">Loading station schedule…</div>'
    return
  }

  const rows = projectWaysideBoard(getWaysideSchedule(myStation), trains, boardFilter)
  if (!rows.length) {
    container.innerHTML = `<div class="empty-state">No ${boardFilter === 'all' ? '' : esc(boardFilter) + ' '}scheduled trains at <b>${esc(myStation)}</b> today.</div>`
    return
  }
  container.innerHTML = rows.map(t => renderCard(t, { showStation: true, wayside: true })).join('')
}

function renderApproaching() {
  const ordered = snapshot
    ? nearestAnchors(snapshot, myStation)
    : ANCHOR_STATIONS.filter(s => s !== myStation)

  $('adj-chips').innerHTML = ['ALL', ...ordered].map(s =>
    `<button type="button" class="chip${adjFilter === s ? ' active' : ''}" data-adj="${s}">${s === 'ALL' ? 'All anchors' : s}</button>`
  ).join('')

  const list = filterApproaching(trains, myStation, adjFilter)
  const container = $('approaching-list')
  if (!list.length) {
    container.innerHTML = '<div class="empty-state">No live trains reported at the selected anchor stations.</div>'
    return
  }
  if (adjFilter === 'ALL') {
    const groups = new Map()
    for (const t of list) {
      if (!groups.has(t.lastStation)) groups.set(t.lastStation, [])
      groups.get(t.lastStation).push(t)
    }
    const html = []
    for (const s of ordered) {
      const items = groups.get(s)
      if (!items?.length) continue
      html.push(`<div class="group-heading">${esc(s)} · ${esc(STATION_NAMES[s] || s)} (${items.length})</div>`)
      html.push(...items.map(t => renderCard(t, { showStation: true, wayside: false })))
    }
    container.innerHTML = html.join('')
  } else {
    container.innerHTML = list.map(t => renderCard(t, { showStation: true, wayside: false })).join('')
  }
}

function renderLookup() {
  const q = $('lookup-input').value.trim()
  const container = $('lookup-list')
  if (!q) {
    container.innerHTML = '<div class="empty-state">Enter a 5-digit train number to search all live trains.</div>'
    return
  }
  const matches = lookupTrains(trains, q)
  if (!matches.length) {
    container.innerHTML = `<div class="empty-state">No live train matching <b>${esc(q)}</b>.</div>`
    return
  }
  container.innerHTML = matches.map(t => renderCard(t, { showStation: true, wayside: false })).join('')
}

function renderAll() {
  $('station-pill-code').textContent = myStation || 'Pick'
  renderFreshness()
  renderBoard()
  renderApproaching()
  renderLookup()
}

function renderStationPicker(query = '') {
  const filtered = filterCatalog(catalog, query)
  const anchors = filtered.filter(s => s.isAnchor)
  const wayside = filtered.filter(s => !s.isAnchor)
  const btnHtml = s =>
    `<button type="button" class="station-opt${s.code === myStation ? ' active' : ''}" data-pick-station="${esc(s.code)}">
      <strong>${esc(s.code)}</strong>
      <span>${esc(s.name)}</span>
      ${s.isAnchor ? '<span class="live-tag">LIVE BOARD</span>' : ''}
    </button>`

  const parts = []
  if (anchors.length) {
    parts.push('<div class="picker-heading">Major / Live Board</div>')
    parts.push(`<div class="station-grid">${anchors.map(btnHtml).join('')}</div>`)
  }

  if (wayside.length) {
    const bySection = new Map()
    for (const s of wayside) {
      if (!bySection.has(s.section)) bySection.set(s.section, [])
      bySection.get(s.section).push(s)
    }
    for (const [sec, items] of bySection) {
      parts.push(`<div class="picker-heading">${esc(sec)} (${items.length})</div>`)
      parts.push(`<div class="station-grid">${items.map(btnHtml).join('')}</div>`)
    }
  }

  if (!parts.length) {
    parts.push(`<div class="empty-state">No station matching <b>${esc(query)}</b>.</div>`)
  }
  $('station-list-scroll').innerHTML = parts.join('')
}

function openStationModal(allowCancel = true) {
  $('station-search').value = ''
  renderStationPicker('')
  $('station-modal-close').hidden = !allowCancel
  $('station-modal').hidden = false
}

function closeStationModal() {
  $('station-modal').hidden = true
}

function switchTab(tab) {
  document.querySelectorAll('.view').forEach(v => {
    const active = v.id === `view-${tab}`
    v.classList.toggle('active', active)
    v.hidden = !active
  })
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab)
  })
}

async function loadSnapshot() {
  for (const url of ['../snapshot.json', '../docs/snapshot.json']) {
    try {
      const res = await fetch(url, { cache: 'force-cache' })
      if (!res.ok) continue
      const data = await res.json()
      if (data?.stations && Array.isArray(data?.legs)) {
        snapshot = data
        catalog = buildStationCatalog(data)
        scheduleCache.clear()
        if (!$('station-modal').hidden) {
          renderStationPicker($('station-search').value)
        }
        renderAll()
        return
      }
    } catch { /* try fallback path */ }
  }
}

async function fetchLive() {
  if (fetching) return
  if (!API_BASE) {
    sourceState = cacheSavedAt ? 'cached' : 'offline'
    renderFreshness()
    return
  }
  fetching = true
  $('btn-refresh').classList.add('spinning')
  try {
    const res = await fetch(`${API_BASE}/api/trains`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const payload = await res.json()
    if (!payload || !Array.isArray(payload.trains)) throw new Error('Invalid payload')
    trains = payload.trains
    lastSync = Date.parse(payload.lastSuccessfulSync) || Date.now()
    cacheSavedAt = Date.now()
    sourceState = 'live'
    saveCache(localStorage, payload, cacheSavedAt)
  } catch {
    sourceState = 'offline'
  } finally {
    fetching = false
    $('btn-refresh').classList.remove('spinning')
    renderAll()
  }
}

function startPolling() {
  stopPolling()
  pollTimer = setInterval(() => {
    if (!document.hidden) fetchLive()
  }, POLL_MS)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

// Event bindings
$('btn-theme').addEventListener('click', () => applyTheme(theme === 'daylight' ? 'dark' : 'daylight'))
$('btn-refresh').addEventListener('click', () => fetchLive())
$('station-pill').addEventListener('click', () => openStationModal(!!myStation))
$('station-modal-close').addEventListener('click', () => closeStationModal())
$('station-search').addEventListener('input', e => renderStationPicker(e.target.value))

$('station-list-scroll').addEventListener('click', e => {
  const btn = e.target.closest('[data-pick-station]')
  if (!btn) return
  myStation = btn.dataset.pickStation
  boardFilter = 'all'
  adjFilter = 'ALL'
  localStorage.setItem(STATION_KEY, myStation)
  closeStationModal()
  renderAll()
})

$('board-chips').addEventListener('click', e => {
  const btn = e.target.closest('[data-filter]')
  if (!btn) return
  boardFilter = btn.dataset.filter
  renderBoard()
})

$('adj-chips').addEventListener('click', e => {
  const btn = e.target.closest('[data-adj]')
  if (!btn) return
  adjFilter = btn.dataset.adj
  renderApproaching()
})

$('lookup-input').addEventListener('input', renderLookup)
$('lookup-clear').addEventListener('click', () => {
  $('lookup-input').value = ''
  $('lookup-input').focus()
  renderLookup()
})

document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
  if (btn.tagName === 'BUTTON') {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab))
  }
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling()
  else { fetchLive(); startPolling() }
})

// Boot
applyTheme(theme)
const cached = loadCache(localStorage)
if (cached) {
  trains = cached.payload.trains
  lastSync = Date.parse(cached.payload.lastSuccessfulSync) || cached.savedAt
  cacheSavedAt = cached.savedAt
  sourceState = 'cached'
}
renderAll()
if (!myStation) openStationModal(false)

loadSnapshot()
fetchLive()
startPolling()

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {})
}
