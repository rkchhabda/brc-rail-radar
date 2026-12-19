// node --test station.test.mjs — platform chart reader and station view.
// Uses made-up chart lines only: real ICMS charts stay on the PCs and are never committed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseLine, parseChart, readXlsxCells, readChartFile, weekday, chartEntry, loadCharts, saveCharts, clearCharts } from './pf-chart.js'
import { stationRows, stationSummary, withPlatforms, platformClashes, divisionStations, occupancy } from './station.js'

// A tiny .xlsx (zip) built here: each file stored or deflated, optional shared strings.
async function makeXlsx(files, deflate) {
  const enc = new TextEncoder(), parts = [], central = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const data = enc.encode(text), nameB = enc.encode(name)
    const body = deflate ? new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : data
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(8, deflate ? 8 : 0, true)
    local.setUint32(18, body.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameB.length, true)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(10, deflate ? 8 : 0, true)
    cen.setUint32(20, body.length, true); cen.setUint32(24, data.length, true); cen.setUint16(28, nameB.length, true); cen.setUint32(42, offset, true)
    parts.push(new Uint8Array(local.buffer), nameB, body); central.push(new Uint8Array(cen.buffer), nameB)
    offset += 30 + nameB.length + body.length
  }
  const size = central.reduce((a, b) => a + b.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true)
  end.setUint32(12, size, true); end.setUint32(16, offset, true)
  return new Uint8Array(await new Blob([...parts, ...central, new Uint8Array(end.buffer)]).arrayBuffer())
}
const SHEET = rows => `<?xml version="1.0"?><worksheet><sheetData>${rows}</sheetData></worksheet>`
const str = (r, v) => `<c r="${r}" t="str" xml:space="preserve"><v xml:space="preserve">${v}</v></c>`

test('chart lines: halt, starts, terminates, days', () => {
  assert.deepEqual(parseLine('1111106:23 - 06:28 1,3'), { train: '11111', arr: 383, dep: 388, kind: '', days: [1, 3] })
  assert.deepEqual(parseLine('22222(O) - 05:05'), { train: '22222', arr: null, dep: 305, kind: 'starts', days: [1, 2, 3, 4, 5, 6, 7] })
  assert.deepEqual(parseLine('3333306:30 - (T)'), { train: '33333', arr: 390, dep: null, kind: 'terminates', days: [1, 2, 3, 4, 5, 6, 7] })
  assert.equal(parseLine('PF No.'), null)
})

test('xlsx: stored inline strings and deflated shared strings give the same chart', async () => {
  const lines = '1111106:23 - 06:28 1,3&#10;22222(O) - 05:05&#10;'
  const inline = await makeXlsx({ 'xl/worksheets/sheet1.xml': SHEET(
    `<row r="1">${str('A1', 'ICMS / TRAIN MASTER')}${str('B1', 'Platform Occupation Chart [Station: XYZ]')}<c r="C1" s="1"><v>46375.5</v></c></row>` +
    `<row r="2">${str('C2', 'Total Trains: 3')}</row><row r="3">${str('A3', 'PF No.')}</row>` +
    `<row r="5"><c r="A5"><v>1</v></c><c r="B5" s="2"/>${str('C5', lines)}</row>` +
    `<row r="6"><c r="A6"><v>2</v></c>${str('H6', '3333306:30 - (T)')}</row>` +
    `<row r="8">${str('A8', 'Remark :')}${str('B8', '1: Mon, 2: Tue')}</row>`) }, false)
  const shared = await makeXlsx({
    'xl/sharedStrings.xml': '<sst><si><t>Platform Occupation Chart [Station: XYZ]</t></si><si><r><t>1111106:23 - 06:28 1,3\n</t></r><r><t>22222(O) - 05:05</t></r></si><si><t>3333306:30 - (T)</t></si><si><t>Total Trains: 3</t></si></sst>',
    'xl/worksheets/sheet1.xml': SHEET('<row r="1"><c r="B1" t="s"><v>0</v></c></row><row r="2"><c r="C2" t="s"><v>3</v></c></row><row r="5"><c r="A5"><v>1</v></c><c r="C5" t="s"><v>1</v></c></row><row r="6"><c r="A6"><v>2</v></c><c r="H6" t="s"><v>2</v></c></row>')
  }, true)
  for (const buf of [inline, shared]) {
    const c = await readChartFile(buf)
    assert.equal(c.station, 'XYZ'); assert.equal(c.total, 3); assert.deepEqual(c.unparsed, [])
    assert.deepEqual(c.entries.map(e => [e.train, e.pf, e.arr ?? e.dep]), [['22222', '1', 305], ['11111', '1', 383], ['33333', '2', 390]])
    assert.deepEqual(c.entries.map(e => e.train).sort(), ['11111', '22222', '33333'])
    assert.deepEqual(c.platforms, ['1', '2'])
  }
  assert.equal((await readChartFile(inline)).exported, '2026-12-19 12:00')
  await assert.rejects(readXlsxCells(new Uint8Array([1, 2, 3])), /Not an .xlsx/)
})

test('a sheet without a station title is refused', () => {
  assert.throws(() => parseChart({ A1: 'Something else' }), /Not a platform occupation chart/)
})

test('weekday and chart entry by day', () => {
  assert.equal(weekday('2026-12-17'), 4)   // Thursday
  assert.equal(weekday('2026-12-20'), 7)   // Sunday
  const chart = { entries: [{ train: '11111', pf: '1', days: [1, 3] }, { train: '11111', pf: '4', days: [4] }, { train: '22222', pf: '2', days: [6] }] }
  assert.equal(chartEntry(chart, '11111', 4).pf, '4')
  assert.equal(chartEntry(chart, '11111', 7), null)
  assert.equal(chartEntry(chart, '22222', 1).otherDay, true)
  assert.equal(chartEntry(chart, '99999', 1), null)
})

test('charts kept per browser, and removed on request', () => {
  const mem = new Map(), store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }
  assert.deepEqual(loadCharts(store), {})
  saveCharts({ XYZ: { station: 'XYZ', entries: [] } }, store)
  assert.equal(loadCharts(store).XYZ.station, 'XYZ')
  clearCharts(store)
  assert.deepEqual(loadCharts(store), {})
  assert.deepEqual(loadCharts({ getItem: () => '{bad' }), {})
})

const run = (n, stops, extra = {}) => ({ n, name: 'T' + n, cat: 'MEMU', start: '2026-12-17', status: 'completed', stops, ...extra })
const report = { meta: { date: '2026-12-17' }, runs: [
  run('11111', [['AAA', 0, null, 300, null, 300, null, 0], ['XYZ', 1, 380, 385, 390, 400, 10, 15], ['BBB', 0, 450, null, 470, null, 20, null]]),
  run('22222', [['XYZ', 1, null, 395, null, 397, null, 2], ['CCC', 1, 420, null, 421, null, 1, null]]),
  run('33333', [['DDD', 1, 300, 302, 300, 302, 0, 0], ['XYZ', 1, 390, null, 405, null, 15, null]]),
  run('44444', [['XYZ', 1, 1450, 1455, 1460, 1465, 10, 10]]),
  run('55555', [['XYZ', 1, 500, 505, null, null, null, null]], { status: 'cancelled' }),
] }

test('station rows: halts, starts and terminating trains on the day only', () => {
  const rows = stationRows(report, 'XYZ')
  assert.deepEqual(rows.map(r => r.n), ['11111', '33333', '22222'])
  const [a, t, s] = rows
  assert.equal(a.lost, 5); assert.equal(a.from, 'AAA'); assert.equal(a.to, 'BBB')
  assert.equal(s.starts, true); assert.equal(s.schArr, null); assert.equal(s.depDelay, 2)
  assert.equal(t.ends, true); assert.equal(t.depDelay, null); assert.equal(t.arrDelay, 15)
  const sum = stationSummary(rows)
  assert.deepEqual([sum.trains, sum.arrivals.valid, sum.departures.valid, sum.lostMinutes, sum.losing5, sum.starts.valid], [3, 2, 2, 5, 1, 1])
  assert.deepEqual(divisionStations(report).map(s => s.code)[0], 'XYZ')
})

test('planned platforms and clashes of actual stays on the same platform', () => {
  const chart = { entries: [{ train: '11111', pf: '1', arr: 380, dep: 385, days: [4] }, { train: '33333', pf: '1', arr: 390, dep: null, days: [4] }, { train: '22222', pf: '2', arr: null, dep: 395, days: [1] }] }
  const rows = withPlatforms(stationRows(report, 'XYZ'), chart, '2026-12-17')
  assert.deepEqual(rows.map(r => r.pf), ['1', '1', '2'])
  assert.equal(rows[2].pfOtherDay, true)
  assert.deepEqual(occupancy(rows[0]), [390, 400])
  const c = platformClashes(rows)
  assert.equal(c.length, 0, '33333 arrived 405, after 11111 left at 400')
  const late = rows.map(r => r.n === '33333' ? { ...r, actArr: 398 } : r)
  const c2 = platformClashes(late)
  assert.equal(c2.length, 1); assert.equal(c2[0].pf, '1'); assert.equal(c2[0].minutes, 2)
  assert.equal(withPlatforms(rows, null, '2026-12-17'), rows)
})

test('real day (frozen 17 Dec records): BRC station rows', () => {
  const rep = JSON.parse(readFileSync(new URL('./test-fixtures/actuals-2026-12-17.json', import.meta.url), 'utf8'))
  const rows = stationRows(rep, 'BRC')
  assert.equal(rows.length, 164)
  const k = rows.find(r => r.n === '12934')
  assert.deepEqual([k.schArr, k.actDep, k.arrDelay, k.depDelay, k.lost], [383, 400, 10, 12, 2])
  assert.ok(rows.every(r => r.sch >= 0 && r.sch < 1440))
  assert.ok(divisionStations(rep).slice(0, 4).some(s => s.code === 'BRC'))
})
