import {
  STATIONS, STATION_NAMES, STATION_KEY, THEME_KEY,
  apiBase, classifyDelay, effectiveTimes,
  filterStationBoard, filterApproaching, lookupTrains,
  saveCache, loadCache, formatIstHHMM, formatAge,
} from './sm-core.js'

const POLL_MS = 60_000
const TIMEOUT_MS = 18_000
const API_BASE = apiBase(location.search)

const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

let myStation = localStorage.getItem(STATION_KEY)
if (!STATIONS.includes(myStation)) myStation = null

let theme = localStorage.getItem(THEME_KEY) === 'daylight' ? 'daylight' : 'dark'
let currentTab = 'board'
let boardFilter = 'all'
let adjFilter = 'ALL'
let trains = []
let lastSync = 0
let cacheSavedAt = 0
let sourceState = 'loading' // 'live' | 'cached' | 'offline'
let pollTimer = null
let fetching = false

function applyTheme(next) {
  theme = next === 'daylight' ? 'daylight' : 'dark'
  document.documentElement.setAttribute('data-theme', theme)
  localStorage.setItem(THEME_KEY, theme)
  const meta = $('theme-color-meta')
  if (meta) meta.setAttribute('content', theme === 'daylight' ? '#f8fafc' : '#000000')
  const btn = $('btn-theme')
  if (btn) btn.textContent = theme === 'daylight' ? '☾' : '☀'
}

function renderCard(t, showStation = false) {
  const delay = classifyDelay(t)
  const tm = effectiveTimes(t)
  const pf = t.platform ? `<span class="pf-badge">PF ${esc(t.platform)}</span>` : ''
  const stn = showStation ? `<span class="stn-badge">${esc(t.lastStation)}</span>` : ''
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
      <div class="badges">${stn}${pf}</div>
      <span class="status-text">${esc(t.status || 'Unknown')}</span>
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

function renderBoard() {
  const container = $('board-list')
  if (!myStation) {
    container.innerHTML = '<div class="empty-state">Select your station to view live trains.</div>'
    return
  }
  const list = filterStationBoard(trains, myStation, boardFilter)
  if (!list.length) {
    container.innerHTML = `<div class="empty-state">No ${boardFilter === 'all' ? '' : esc(boardFilter) + ' '}trains on <b>${esc(myStation)}</b> right now.</div>`
    return
  }
  container.innerHTML = list.map(t => renderCard(t, false)).join('')
}

function renderApproaching() {
  const others = STATIONS.filter(s => s !== myStation)
  $('adj-chips').innerHTML = ['ALL', ...others].map(s =>
    `<button type="button" class="chip${adjFilter === s ? ' active' : ''}" data-adj="${s}">${s === 'ALL' ? 'All 7' : s}</button>`
  ).join('')

  const list = filterApproaching(trains, myStation, adjFilter)
  const container = $('approaching-list')
  if (!list.length) {
    container.innerHTML = '<div class="empty-state">No live trains reported at the selected stations.</div>'
    return
  }
  if (adjFilter === 'ALL') {
    const groups = new Map()
    for (const t of list) {
      if (!groups.has(t.lastStation)) groups.set(t.lastStation, [])
      groups.get(t.lastStation).push(t)
    }
    const html = []
    for (const s of others) {
      const items = groups.get(s)
      if (!items?.length) continue
      html.push(`<div class="group-heading">${esc(s)} · ${esc(STATION_NAMES[s] || s)} (${items.length})</div>`)
      html.push(...items.map(t => renderCard(t, true)))
    }
    container.innerHTML = html.join('')
  } else {
    container.innerHTML = list.map(t => renderCard(t, true)).join('')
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
  container.innerHTML = matches.map(t => renderCard(t, true)).join('')
}

function renderAll() {
  $('station-pill-code').textContent = myStation || 'Pick'
  renderFreshness()
  renderBoard()
  renderApproaching()
  renderLookup()
}

function openStationModal(allowCancel = true) {
  $('station-grid').innerHTML = STATIONS.map(code =>
    `<button type="button" class="station-opt${code === myStation ? ' active' : ''}" data-pick-station="${code}">
      <strong>${code}</strong><span>${esc(STATION_NAMES[code])}</span>
    </button>`
  ).join('')
  $('station-modal-close').hidden = !allowCancel
  $('station-modal').hidden = false
}

function closeStationModal() {
  $('station-modal').hidden = true
}

function switchTab(tab) {
  currentTab = tab
  document.querySelectorAll('.view').forEach(v => {
    const active = v.id === `view-${tab}`
    v.classList.toggle('active', active)
    v.hidden = !active
  })
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab)
  })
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
    sourceState = trains.length && cacheSavedAt ? 'offline' : 'offline'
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

$('station-grid').addEventListener('click', e => {
  const btn = e.target.closest('[data-pick-station]')
  if (!btn) return
  myStation = btn.dataset.pickStation
  adjFilter = 'ALL'
  localStorage.setItem(STATION_KEY, myStation)
  closeStationModal()
  renderAll()
})

document.querySelectorAll('.chip[data-filter]').forEach(btn => {
  btn.addEventListener('click', () => {
    boardFilter = btn.dataset.filter
    document.querySelectorAll('.chip[data-filter]').forEach(c => c.classList.toggle('active', c === btn))
    renderBoard()
  })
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

fetchLive()
startPolling()

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {})
}
