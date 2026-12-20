// Pure, DOM-free logic for the Station Master Mobile PWA (unit-testable with node --test).

export const LIVE_API_BASE_URL = 'https://brc-rail-radar.duckdns.org'
export const STATIONS = ['BRC', 'ANND', 'BH', 'GDA', 'PRTN', 'EKNR', 'ST', 'ADI']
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

export function addMinutes(hhmm, delta) {
  const base = clockMinutes(hhmm)
  if (base == null || !Number.isFinite(delta)) return null
  const total = ((base + Math.round(delta)) % 1440 + 1440) % 1440
  const h = String(Math.floor(total / 60)).padStart(2, '0')
  const m = String(total % 60).padStart(2, '0')
  return `${h}:${m}`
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
    return STATIONS.includes(t.lastStation)
  })
  return sortByEffectiveTime(list)
}

export function lookupTrains(trains, query) {
  const q = String(query ?? '').replace(/\D/g, '')
  if (!q) return []
  return sortByEffectiveTime((trains || []).filter(t => String(t?.trainNumber || '').includes(q)))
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
