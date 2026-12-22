// Pure, DOM-free logic for the Station Master Mobile PWA (unit-testable with node --test).

export const LIVE_API_BASE_URL = 'https://brc-rail-radar.duckdns.org'
export const ANCHOR_STATIONS = ['BRC', 'ANND', 'BH', 'GDA', 'PRTN', 'EKNR', 'ST', 'ADI']
export const STATIONS = ANCHOR_STATIONS
export const STATION_NAMES = {
  BRC: 'Vadodara',
  ANND: 'Anand',
  BH: 'Bharuch',
  GDA: 'Godhra',
  PRTN: 'Pratapnagar',
  EKNR: 'Ekta Nagar',
  ST: 'Surat',
  ADI: 'Ahmedabad',
}

export const CACHE_KEY = 'brc-sm-trains-cache-v1'
export const STATION_KEY = 'brc-sm-station'
export const THEME_KEY = 'brc-sm-theme'

// ?api=http://localhost:8000 reads a local backend; ?api=off uses cache only. All other origins ignored.
export function apiBase(search = '', fallback = LIVE_API_BASE_URL) {
  const asked = new URLSearchParams(search).get('api')
  if (!asked) return fallback
  if (asked === 'off') return null
  try {
    const url = new URL(asked)
    if (/^https?:$/.test(url.protocol) && ['localhost', '127.0.0.1'].includes(url.hostname)) {
      return url.origin
    }
  } catch { /* ignore invalid URL */ }
  return fallback
}

export function clockMinutes(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export function secToHHMM(sec) {
  if (!Number.isFinite(sec)) return null
  const totalMin = ((Math.floor(sec / 60) % 1440) + 1440) % 1440
  const h = String(Math.floor(totalMin / 60)).padStart(2, '0')
  const m = String(totalMin % 60).padStart(2, '0')
  return `${h}:${m}`
}

export function addMinutes(hhmm, delta) {
  const base = clockMinutes(hhmm)
  if (base == null || !Number.isFinite(delta)) return null
  const total = ((base + Math.round(delta)) % 1440 + 1440) % 1440
  const h = String(Math.floor(total / 60)).padStart(2, '0')
  const m = String(total % 60).padStart(2, '0')
  return `${h}:${m}`
}

export function istWeekdayBit(ms = Date.now()) {
  const istDay = Math.floor((ms / 1000 + 19800) / 86400)
  // 1970-01-01 was Thursday (4)
  const dow = ((istDay + 4) % 7 + 7) % 7
  return 1 << dow
}

export function classifyDelay(train) {
  if (train?.status === 'Cancelled') return { kind: 'cancelled', label: 'Cancelled' }
  const d = train?.delayMinutes
  if (d == null || !Number.isFinite(d)) return { kind: 'unknown', label: 'Delay unknown' }
  if (d <= 0) return { kind: 'on-time', label: 'On Time' }
  if (d < 30) return { kind: 'late-mod', label: `${d}m late` }
  return { kind: 'late-high', label: `${d}m late` }
}

// Effective arrival/departure timing (actual if occurred, else expected or ~TT+delay).
export function effectiveTimes(train) {
  const sta = train?.scheduledArrival || null
  const std = train?.scheduledDeparture || null
  const delay = Number.isFinite(train?.delayMinutes) ? train.delayMinutes : null

  const arrActual = train?.actualArrival || null
  const arrEst = !arrActual ? (train?.expectedArrival || (sta && delay != null ? addMinutes(sta, delay) : null)) : null
  const depActual = train?.actualDeparture || null
  const depEst = !depActual ? (train?.expectedDeparture || (std && delay != null ? addMinutes(std, delay) : null)) : null

  return {
    sta,
    std,
    arrDisplay: arrActual || (arrEst ? `~${arrEst}` : '—'),
    depDisplay: depActual || (depEst ? `~${depEst}` : '—'),
    sortMinutes: clockMinutes(arrActual || arrEst || depActual || depEst || sta || std) ?? 9999,
  }
}

export function sortByEffectiveTime(trains) {
  return [...(trains || [])].sort((a, b) => {
    const da = effectiveTimes(a).sortMinutes
    const db = effectiveTimes(b).sortMinutes
    if (da !== db) return da - db
    return String(a.trainNumber || '').localeCompare(String(b.trainNumber || ''))
  })
}

export function filterStationBoard(trains, station, filter = 'all') {
  const list = (trains || []).filter(t => t && t.lastStation === station)
  const filtered = list.filter(t => {
    if (filter === 'expected') return t.status === 'Expected'
    if (filter === 'delayed') return Number.isFinite(t.delayMinutes) && t.delayMinutes > 0 && t.status !== 'Cancelled'
    if (filter === 'done') return t.status === 'Arrived' || t.status === 'Departed'
    return true
  })
  return sortByEffectiveTime(filtered)
}

export function filterApproaching(trains, myStation, filterStation = 'ALL') {
  const list = (trains || []).filter(t => {
    if (!t || t.lastStation === myStation) return false
    if (filterStation !== 'ALL' && t.lastStation !== filterStation) return false
    return ANCHOR_STATIONS.includes(t.lastStation)
  })
  return sortByEffectiveTime(list)
}

export function lookupTrains(trains, query) {
  const q = String(query ?? '').replace(/\D/g, '')
  if (!q) return []
  return sortByEffectiveTime((trains || []).filter(t => String(t?.trainNumber || '').includes(q)))
}

// ---------- All-station catalog & anchor-projected wayside board ----------

export function buildStationCatalog(snapshot) {
  const map = snapshot?.stations || {}
  const anchorSet = new Set(ANCHOR_STATIONS)
  return Object.entries(map)
    .map(([code, meta]) => ({
      code,
      name: Array.isArray(meta) ? String(meta[2] || code) : code,
      section: Array.isArray(meta) ? String(meta[4] || 'Other') : 'Other',
      isAnchor: anchorSet.has(code),
    }))
    .sort((a, b) => a.code.localeCompare(b.code))
}

export function filterCatalog(catalog, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return catalog
  return catalog.filter(s =>
    s.code.toLowerCase().includes(q) ||
    s.name.toLowerCase().includes(q) ||
    s.section.toLowerCase().includes(q)
  )
}

// Build scheduled stops and run-through passes for any station from snapshot.json legs.
export function buildStationSchedule(snapshot, stationCode, weekdayBit = null) {
  const legs = snapshot?.legs || []
  const trainsMeta = snapshot?.trains || {}
  const byTrain = new Map()

  for (const l of legs) {
    const [num, from, to, depSec, arrSec, dwell, mask, , , , , , kind] = l
    if (weekdayBit != null && mask != null && !(mask & weekdayBit)) continue
    if (from !== stationCode && to !== stationCode) continue

    let row = byTrain.get(num)
    if (!row) {
      const meta = trainsMeta[num] || {}
      row = {
        trainNumber: num,
        trainName: meta.name || '',
        category: meta.category || '',
        arrSec: null,
        depSec: null,
        isPass: false,
        fromStation: null,
        toStation: null,
      }
      byTrain.set(num, row)
    }

    if (to === stationCode) {
      row.arrSec = arrSec
      row.fromStation = from
      if (kind === 'pass') {
        row.isPass = true
        row.depSec = arrSec
      } else if (dwell > 0 && row.depSec == null) {
        row.depSec = arrSec + dwell
      }
    }
    if (from === stationCode) {
      row.depSec = depSec
      row.toStation = to
      if (kind === 'pass' && row.arrSec == null) {
        row.isPass = true
        row.arrSec = depSec
      }
    }
  }

  return [...byTrain.values()].map(r => ({
    trainNumber: r.trainNumber,
    trainName: r.trainName,
    category: r.category,
    isPass: r.isPass,
    scheduledArrival: r.arrSec != null ? secToHHMM(r.arrSec) : null,
    scheduledDeparture: r.depSec != null ? secToHHMM(r.depSec) : null,
    fromStation: r.fromStation,
    toStation: r.toStation,
  }))
}

// Cross-reference a wayside station's static schedule against live /api/trains delays.
export function projectWaysideBoard(scheduleRows, liveTrains, filter = 'all') {
  const liveByNum = new Map()
  for (const t of liveTrains || []) {
    if (t?.trainNumber) liveByNum.set(t.trainNumber, t)
  }

  const projected = (scheduleRows || []).map(s => {
    const live = liveByNum.get(s.trainNumber)
    const hasLive = !!live
    const delay = hasLive && Number.isFinite(live.delayMinutes) ? live.delayMinutes : null
    const eta = s.scheduledArrival && delay != null ? addMinutes(s.scheduledArrival, delay) : null
    const etd = s.scheduledDeparture && delay != null ? addMinutes(s.scheduledDeparture, delay) : null

    return {
      trainNumber: s.trainNumber,
      trainName: live?.trainName || s.trainName,
      category: s.category,
      isPass: !!s.isPass,
      scheduledArrival: s.scheduledArrival,
      scheduledDeparture: s.scheduledDeparture,
      expectedArrival: eta,
      expectedDeparture: etd,
      actualArrival: null,
      actualDeparture: null,
      delayMinutes: delay,
      status: hasLive ? (live.status || 'Expected') : 'Scheduled',
      platform: live?.platform || null,
      lastStation: hasLive ? live.lastStation : null,
      boardMode: hasLive ? 'projected' : 'schedule',
    }
  })

  const filtered = projected.filter(r => {
    if (filter === 'stopping') return !r.isPass
    if (filter === 'passing') return r.isPass
    if (filter === 'delayed') return Number.isFinite(r.delayMinutes) && r.delayMinutes > 0 && r.status !== 'Cancelled'
    return true
  })

  return sortByEffectiveTime(filtered)
}

// Return anchor stations ordered by relevance (same section first, then adjacent links).
export function nearestAnchors(snapshot, stationCode) {
  const st = snapshot?.stations || {}
  const targetSection = st[stationCode]?.[4] || ''
  const sameSection = []
  const others = []
  for (const code of ANCHOR_STATIONS) {
    if (code === stationCode) continue
    if (targetSection && st[code]?.[4] === targetSection) sameSection.push(code)
    else others.push(code)
  }
  return [...sameSection, ...others]
}

export function saveCache(storage, payload, savedAt = Date.now()) {
  if (!storage || !payload || !Array.isArray(payload.trains)) return false
  try {
    storage.setItem(CACHE_KEY, JSON.stringify({ payload, savedAt }))
    return true
  } catch {
    return false
  }
}

export function loadCache(storage) {
  if (!storage) return null
  try {
    const raw = storage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.payload || !Array.isArray(parsed.payload.trains)) return null
    return { payload: parsed.payload, savedAt: Number(parsed.savedAt) || 0 }
  } catch {
    return null
  }
}

export function formatIstHHMM(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ms)
}

export function formatAge(savedAt, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - savedAt) / 60_000))
  return mins <= 0 ? 'just now' : `${mins}m ago`
}
