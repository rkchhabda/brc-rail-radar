// Engineering Allowance (EA) and Traffic Recovery (TR) time from the Vadodara Division Working Time Table
// 2026 (allowances.json, built from the WTT by OCR and checked against each page's EA/TR totals).
// A late train can make up this time: minutes listed at a station are made up on the run into it.
// Used for forecasts only: where a train is now still comes from its reported delay.

// payload → Map(train number → Map(station code → { ea, tr, flag }))
export function allowanceIndex(payload) {
  const out = new Map()
  for (const [n, rows] of Object.entries(payload?.trains || {})) {
    if (!/^\d{5}$/.test(n) || !Array.isArray(rows)) continue
    const m = new Map()
    for (const r of rows) {
      const [code, ea, tr, flag] = r
      if (typeof code !== 'string' || !Number.isFinite(ea) || !Number.isFinite(tr) || ea < 0 || tr < 0) continue
      const old = m.get(code)
      m.set(code, { ea: (old?.ea || 0) + ea, tr: (old?.tr || 0) + tr, flag: Boolean(flag || old?.flag) })
    }
    if (m.size) out.set(n, m)
  }
  return out
}

// Minutes that can be made up after timeline row `i`, up to and including row `j`.
export function recoverable(rows, allow, i, j) {
  if (!allow) return 0
  let sum = 0
  for (let k = Math.max(i + 1, 0); k <= j && k < rows.length; k++) {
    const a = allow.get(rows[k].code)
    if (a && rows.findIndex(r => r.code === rows[k].code) === k) sum += a.ea + a.tr   // once per station
  }
  return sum
}

// Expected delay at timeline row j for a train `delay` minutes late at row `anchor`: the allowances
// ahead are used up first, and a late train never becomes early by it.
export function delayAhead(rows, allow, anchor, delay, j) {
  if (j <= anchor || delay <= 0) return delay
  return Math.max(0, delay - recoverable(rows, allow, anchor, j))
}
