import { requestLive, readLive } from './live.js'

export class LiveDataManager {
  constructor() {
    this.reports = new Map()
    this.pending = new Map()
    this.backoffUntil = 0
    this.lastSuccess = null
  }

  async request(number, istDay) {
    if (this.pending.has(number + '@' + istDay)) return this.pending.get(number + '@' + istDay)
    if (Date.now() < this.backoffUntil) return { unavailable: true, reason: 'Temporary live-data backoff' }
    const promise = (async () => {
      try {
        const result = await requestLive(number, istDay)
        const report = readLive(result.raw, number, istDay)
        const entry = { report, cached: result.cached, at: result.at }
        this.reports.set(number, entry)
        this.lastSuccess = Date.now()
        return entry
      } catch (error) {
        if (/429|busy|rate limited/i.test(error.message)) this.backoffUntil = Date.now() + 30_000
        return { unavailable: true, reason: error.message }
      } finally {
        this.pending.delete(number + '@' + istDay)
      }
    })()
    this.pending.set(number + '@' + istDay, promise)
    return promise
  }

  get(number) {
    return this.reports.get(number) || null
  }

  stats() {
    const valid = [...this.reports.values()].filter(v => v.report && !v.report.cancelled).length
    const stale = [...this.reports.values()].filter(v => v.report?.old).length
    return { valid, stale, lastSuccess: this.lastSuccess }
  }
}
