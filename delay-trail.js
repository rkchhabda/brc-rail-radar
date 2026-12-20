// Each train's reported position and delay over time, from whatever live source reported it
// (NTES backend, Loko live map or station feeds, a train's own Check). Two readings at different
// places give the minutes lost or regained between them, which is what Section performance shows.
// Kept in this browser for the current day so a reload does not lose the trail.

const KEY = 'brc-delay-trail'
const KEEP_MS = 30 * 3600_000
const MAX_POINTS = 60

export class DelayTrail {
  constructor(store = globalThis.localStorage) {
    this.store = store
    this.runs = new Map()
    try {
      const saved = JSON.parse(store?.getItem(KEY) || 'null')
      if (Array.isArray(saved)) for (const [k, pts] of saved) if (Array.isArray(pts)) this.runs.set(k, pts)
    } catch { /* start empty */ }
  }

  // A reading: where the train was reported, when, and its delay in minutes then.
  note(number, day, { code, at, delay }) {
    if (!/^\d{5}$/.test(number) || !code || !Number.isFinite(at) || !Number.isInteger(delay)) return false
    const key = number + '|' + day
    const pts = this.runs.get(key) || []
    const last = pts.at(-1)
    if (last && (at <= last.at || (last.code === code && last.delay === delay))) return false
    pts.push({ code, at, delay })
    if (pts.length > MAX_POINTS) pts.splice(0, pts.length - MAX_POINTS)
    this.runs.set(key, pts)
    return true
  }

  points(number, day) { return this.runs.get(number + '|' + day) || [] }

  // The latest change between two places: the newest reading and the newest earlier one elsewhere.
  // gain and recovery are in seconds, as in sim.js performanceFor (positive = less delay).
  segment(number, day) {
    const pts = this.points(number, day)
    const b = pts.at(-1)
    if (!b) return null
    const a = pts.slice(0, -1).reverse().find(p => p.code !== b.code)
    if (!a) return null
    const change = (b.delay - a.delay) * 60
    return { a: a.code, b: b.code, dep: a.at, at: b.at, fromTrail: true, entryDelay: a.delay * 60, exitDelay: b.delay * 60,
      gain: -change, recovery: Math.max(0, a.delay) * 60 - Math.max(0, b.delay) * 60 }
  }

  prune(now = Date.now()) {
    for (const [k, pts] of this.runs) if (!pts.length || now - pts.at(-1).at > KEEP_MS) this.runs.delete(k)
  }
  save(now = Date.now()) {
    this.prune(now)
    try { this.store?.setItem(KEY, JSON.stringify([...this.runs])) } catch { /* storage full or blocked */ }
  }
}
