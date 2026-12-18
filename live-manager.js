import { requestLive, readLive, reportKey, PROVIDER } from './live.js?v=super1'

export class LiveDataManager {
  constructor() {
    this.reports = new Map()
    this.pending = new Map()
    this.backoffUntil = 0
    this.lastSuccess = null
  }

  async request(number, istDay, variant = '', provider = PROVIDER) {
    const key = reportKey(number, istDay, provider, variant)
    if (this.pending.has(key)) return this.pending.get(key)
    if (Date.now() < this.backoffUntil) return { unavailable: true, reason: 'Temporary live-data backoff' }
    const promise = (async () => {
      try {
        const result = await requestLive(number, istDay, fetch, Date.now(), provider, variant)
        const report = readLive(result.raw, number, istDay)
        const entry = { key, report, cached: result.cached, at: result.at }
        this.reports.set(key, entry)
        if (this.reports.size > 30) this.reports.delete(this.reports.keys().next().value)
        if (!entry.cached) this.lastSuccess = entry.at
        return entry
      } catch (error) {
        if (/429|busy|rate limited/i.test(error.message)) this.backoffUntil = Date.now() + 30_000
        return { unavailable: true, reason: error.message }
      } finally {
        this.pending.delete(key)
      }
    })()
    this.pending.set(key, promise)
    return promise
  }

  get(number, istDay, variant = '', provider = PROVIDER) {
    return this.reports.get(reportKey(number, istDay, provider, variant)) || null
  }

  stats() {
    const reports = [...this.reports.values()].map(v => v.report)
    const old = r => Date.now() - r.stamp > 30 * 60_000
    const valid = reports.filter(r => !old(r) && !r.cancelled && r.latest).length
    const stale = reports.filter(old).length
    return { valid, stale, lastSuccess: this.lastSuccess }
  }
}
