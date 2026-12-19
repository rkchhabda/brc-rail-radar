// Platform occupation charts (ICMS "Platform Occupation Chart" .xlsx exports), read in the browser.
// The files never leave the PC: they are read here and kept only in this browser's localStorage.
// Nothing from these charts is committed to the repository or published.

const SIG_END = 0x06054b50, SIG_CENTRAL = 0x02014b50, SIG_LOCAL = 0x04034b50

// Read the files of a .zip (an .xlsx) into { name: Uint8Array }. Stored and deflated entries only.
export async function unzip(buffer, wanted = () => true) {
  const bytes = new Uint8Array(buffer), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === SIG_END) { end = i; break }
  if (end < 0) throw Error('Not an .xlsx file')
  const count = view.getUint16(end + 10, true)
  let p = view.getUint32(end + 16, true)
  const out = {}
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== SIG_CENTRAL) throw Error('Damaged .xlsx file')
    const method = view.getUint16(p + 10, true), size = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true)
    const local = view.getUint32(p + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extra + comment
    if (!wanted(name)) continue
    if (view.getUint32(local, true) !== SIG_LOCAL) throw Error('Damaged .xlsx file')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const raw = bytes.subarray(start, start + size)
    if (method === 0) out[name] = raw
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
    else throw Error('Unsupported compression in .xlsx file')
  }
  return out
}

const unescapeXml = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, named) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[named.toLowerCase()])
const texts = xml => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unescapeXml(m[1])).join('')

// Cells of the first worksheet as { A1: 'text', ... } (numbers kept as text).
export async function readXlsxCells(buffer) {
  const files = await unzip(buffer, n => /^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml)$/.test(n))
  const dec = new TextDecoder()
  const sheet = Object.keys(files).filter(n => n.startsWith('xl/worksheets/')).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)))[0]
  if (!sheet) throw Error('No worksheet in the file')
  const shared = files['xl/sharedStrings.xml'] ? [...dec.decode(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1])) : []
  const cells = {}
  for (const m of dec.decode(files[sheet]).matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = m[1].match(/\br="([A-Z]+\d+)"/)?.[1], type = m[1].match(/\bt="(\w+)"/)?.[1], body = m[2] || ''
    if (!ref) continue
    const v = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]
    const value = type === 's' ? shared[+v] : type === 'inlineStr' ? texts(body) : v != null ? unescapeXml(v) : ''
    if (value != null && value !== '') cells[ref] = value
  }
  return cells
}

const LINE = /^(\d{5})(?:\((O)\)|(\d\d):(\d\d))\s*-\s*(?:\((T)\)|(\d\d):(\d\d))\s*([1-7](?:,[1-7])*)?\s*$/
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

// One chart line: "1293406:23 - 06:28 1,3", "69215(O) - 05:05", "6922206:30 - (T)".
export function parseLine(line) {
  const m = String(line).trim().match(LINE)
  if (!m) return null
  const [, train, o, ah, am, t, dh, dm, days] = m
  return { train, arr: o ? null : +ah * 60 + +am, dep: t ? null : +dh * 60 + +dm,
    kind: o ? 'starts' : t ? 'terminates' : '', days: days ? days.split(',').map(Number) : [1, 2, 3, 4, 5, 6, 7] }
}

// A chart from worksheet cells: station, platform rows (column A number), entries in columns B onward.
export function parseChart(cells) {
  const all = Object.values(cells).join('\n')
  const station = all.match(/Station:\s*([A-Z]+)/)?.[1]
  if (!station) throw Error('Not a platform occupation chart (no "Station:" title)')
  const total = +(all.match(/Total Trains:\s*(\d+)/)?.[1] || NaN)
  const serial = Object.entries(cells).find(([k, v]) => /^[A-Z]1$/.test(k) && /^\d{5}\.\d+$/.test(v))?.[1]
  const exported = serial ? new Date(Math.round((+serial - 25569) * 86400000)).toISOString().slice(0, 16).replace('T', ' ') : null
  const entries = [], unparsed = []
  for (const [ref, v] of Object.entries(cells)) {
    const [, col, row] = ref.match(/^([A-Z]+)(\d+)$/)
    if (col === 'A' || col.length > 1) continue
    const pf = cells['A' + row]
    if (!/^\d+$/.test(String(pf).trim())) continue
    for (const line of String(v).split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      const e = parseLine(line)
      if (e) entries.push({ ...e, pf: String(+pf) }); else unparsed.push(line)
    }
  }
  entries.sort((a, b) => (a.arr ?? a.dep) - (b.arr ?? b.dep) || a.train.localeCompare(b.train))
  return { station, total, exported, entries, unparsed, platforms: [...new Set(entries.map(e => e.pf))].sort((a, b) => a - b) }
}

export async function readChartFile(buffer) { return parseChart(await readXlsxCells(buffer)) }

// Day of week 1 = Mon … 7 = Sun for a reporting date, as in the chart's day codes.
export const weekday = date => (new Date(date + 'T12:00:00+05:30').getUTCDay() + 6) % 7 + 1

// The chart entry for a train on a weekday; if none runs that day, the train's only entry (marked otherDay).
export function chartEntry(chart, train, day) {
  const list = (chart?.entries || []).filter(e => e.train === train)
  const exact = list.find(e => e.days.includes(day))
  if (exact) return exact
  return list.length === 1 ? { ...list[0], otherDay: true } : null
}

const KEY = 'brc-pf-charts'
export function loadCharts(store = globalThis.localStorage) {
  try { return JSON.parse(store?.getItem(KEY) || '{}') || {} } catch { return {} }
}
export function saveCharts(charts, store = globalThis.localStorage) {
  try { store?.setItem(KEY, JSON.stringify(charts)); return true } catch { return false }
}
export function clearCharts(store = globalThis.localStorage) {
  try { store?.removeItem(KEY) } catch {}
}
