// node --test board-loss.test.mjs — time lost by board. Fictional trains on the real board paths,
// plus checks on every train in docs/actuals and the acceptance train 12934 of 17 Dec 2026.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { MONITORING_GROUPS } from './network-config.js?v=lines1'
import { boardIndex, context, trainPieces, boardLoss, boardTable, boardTrains, netIndex, totalChange } from './board-loss.js'

// Every neighbouring pair on the board paths is 1 km unless set otherwise: splits are easy to read.
const unitKm = Object.fromEntries(MONITORING_GROUPS.flatMap(g => g.paths.flatMap(p => p.slice(1).map((c, i) => [[p[i], c].sort().join('-'), 1]))))
const ctx = context({ km: unitKm }, { inside: { ND: { GER: 3 }, BRC: { ST: 4 } }, outside: { ADI: ['GER', 1], UDN: ['ST', 1] } })
// [code, inDivision, schArr, schDep, actArr, actDep, arrDelay, depDelay]
const at = (code, inDiv, arr, dep, arrDelay, depDelay = arrDelay) => [code, inDiv, arr, dep, null, null, arrDelay, depDelay]
const run = (n, stops, cat = 'MEX') => ({ n, start: '2026-12-17', name: 'TEST ' + n, cat, status: 'completed', stops })
const sum = (pieces, board) => pieces.filter(p => p.board === board && p.kind !== 'boundary').reduce((s, p) => s + p.minutes, 0)
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)

test('rule 3 input: shared stations come from MONITORING_GROUPS', () => {
  assert.deepEqual([...boardIndex().shared].sort(), ['ANND', 'BJW', 'MYG', 'PIO', 'VS'])
})

test('rule 1/2: a running piece inside one board is exact, a halt in one board goes to it', () => {
  const p = trainPieces(run('19001', [at('BH', 1, 595, 600, 2, 3), at('ST', 1, 650, null, 7, null)]), ctx)
  assert.deepEqual(p.map(x => [x.kind, x.board, x.minutes, x.basis]),
    [['halt', 'group-1', 1, 'exact'], ['running', 'group-1', 4, 'exact']])
})

test('rule 2: a running piece across a board handover is split by km, estimated split', () => {
  // BRC → BH passes MYG: 5 km on the BRC board (BRC VS MPR VRM ITA MYG), 6 km on the ST board
  const p = trainPieces(run('19003', [at('BRC', 1, 595, 600, 0), at('BH', 1, 690, 692, 11)]), ctx).filter(x => x.kind === 'running')
  assert.deepEqual(p.map(x => [x.board, x.km, x.basis]), [['group-2', 5, 'estimated split'], ['group-1', 6, 'estimated split']])
  close(p[0].minutes, 5); close(p[1].minutes, 6)
})

test('a train that makes up time has negative pieces and counts as made up', () => {
  const r = run('12009', [at('BRC', 1, 595, 600, 10), at('BH', 1, 690, 692, -1, -1)], 'SHT')
  const rows = boardLoss({ runs: [r] }, ctx)
  close(rows.find(e => e.board === 'group-2').net, -5); close(rows.find(e => e.board === 'group-1').net, -6)
  const t = boardTable(rows)
  close(t.division.made, 11); close(t.division.lost, 0)
})

test('rule 3: a halt at a shared station goes to the board the train came from', () => {
  // ND (GER board) → ANND, 4 minutes lost while halted at ANND, then on towards GDA (GDA board)
  const p = trainPieces(run('19005', [at('ND', 1, 595, 600, 0), at('ANND', 1, 615, 620, 1, 5), at('SNA', 1, 640, 641, 6)]), ctx)
  const halt = p.find(x => x.kind === 'halt' && x.from === 'ANND')
  assert.deepEqual([halt.board, halt.minutes, halt.basis], ['group-3', 4, 'exact'])
  close(sum(p, 'group-3'), 5); close(sum(p, 'group-4'), 1)
})

test('rule 3: at its first halt in the division, a shared-station halt goes to the next running piece', () => {
  const p = trainPieces(run('19007', [at('XYZ', 0, 580, 582, 0), at('ANND', 1, 615, 620, 1, 5), at('SNA', 1, 640, 641, 6)]), ctx)
  const halt = p.find(x => x.kind === 'halt')
  assert.deepEqual([halt.board, halt.minutes], ['group-4', 4])
})

test('rule 4: a missing delay at a halt is bridged to the next reported delay and split by km', () => {
  // KIM has no report: ST board only, so the bridged piece is exact
  let p = trainPieces(run('19009', [at('ST', 1, 595, 600, 0), at('KIM', 1, 620, 621, null, null), at('BH', 1, 650, 652, 6)]), ctx)
  const r = p.find(x => x.kind === 'running')
  assert.deepEqual([r.from, r.to, r.board, r.minutes, r.bridged, r.basis], ['ST', 'BH', 'group-1', 6, true, 'exact'])
  // ITA has no report: bridged BRC → BH crosses MYG, so the piece is an estimated split
  p = trainPieces(run('19011', [at('BRC', 1, 595, 600, 0), at('ITA', 1, 630, 631, null, null), at('BH', 1, 690, 692, 11)]), ctx)
  assert.deepEqual(p.filter(x => x.kind === 'running').map(x => [x.board, x.basis, x.bridged]),
    [['group-2', 'estimated split', true], ['group-1', 'estimated split', true]])
  // Arrival reported but departure missing: the halt time is inside the bridged running piece
  p = trainPieces(run('19013', [at('ST', 1, 595, 600, 0), at('KIM', 1, 620, 621, 2, null), at('BH', 1, 650, 652, 6)]), ctx)
  assert.deepEqual(p.filter(x => x.kind === 'running').map(x => [x.from, x.to, x.minutes]), [['ST', 'KIM', 2], ['KIM', 'BH', 4]])
})

test('rule 4: a halt on no board path between two board stations is passed over, not left out', () => {
  // KSB → HAT (not a board station) → PAO, all ST board
  const p = trainPieces(run('19019', [at('KSB', 1, 595, 600, 1), at('HAT', 0, 605, 606, null, null), at('PAO', 1, 612, 613, 4)]), ctx)
  const r = p.find(x => x.kind === 'running')
  assert.deepEqual([r.from, r.to, r.board, r.minutes, r.basis], ['KSB', 'PAO', 'group-1', 3, 'exact'])
})

test('rule 5: no known route or no km is not attributed but stays in the division total', () => {
  const r = run('59001', [at('BRC', 1, null, 600, null, 0), at('EKNR', 1, 720, null, 7, null)], 'PAS')
  const p = trainPieces(r, ctx)
  assert.deepEqual(p.map(x => [x.board, x.basis, x.minutes]), [[null, 'not attributed', 7]])
  const rows = boardLoss({ runs: [r] }, ctx)
  assert.deepEqual(rows.map(e => [e.board, e.net, e.notAttributed]), [['division', 7, 7]])
  const t = boardTable(rows)
  assert.deepEqual([t.division.notAttributedTrains, t.division.notAttributed, t.boards.every(b => b.trains === 0)], [1, 7, true])
  // A pair with no km is not attributed either
  const noKm = context({ km: { ...unitKm, 'BH-CVJ': undefined } })
  assert.equal(trainPieces(run('19015', [at('BRC', 1, 595, 600, 0), at('BH', 1, 690, 692, 11)]), noKm).find(x => x.kind === 'running').basis, 'not attributed')
})

test('rule 6: entry and exit through GER or ST without a halt are estimated and kept apart', () => {
  // ADI → ND passes GER: 1 km outside, 3 km inside; ADI 0, ND 8 → GER 2, inside part +6
  // BRC → UDN passes ST: 4 km inside, 1 km outside; BRC 9, UDN 14 → ST 13, inside part +4
  const r = run('12933', [at('ADI', 0, null, 600, null, 0), at('ND', 1, 640, 642, 8, 8), at('BRC', 1, 700, 702, 9, 9), at('UDN', 0, 800, 801, 14)])
  const p = trainPieces(r, ctx).filter(x => x.kind === 'boundary')
  assert.deepEqual(p.map(x => [x.from, x.to, x.board, x.basis]), [['BRC', 'ST', 'group-2', 'boundary estimate'], ['BRC', 'ST', 'group-1', 'boundary estimate'], ['GER', 'ND', 'group-3', 'boundary estimate']])
  close(p.filter(x => x.to === 'ST').reduce((s, x) => s + x.minutes, 0), 4)
  close(p.find(x => x.to === 'ND').minutes, 6)
  const rows = boardLoss({ runs: [r] }, ctx), ger = rows.find(e => e.board === 'group-3')
  close(ger.net, 9 / 10); close(ger.boundary, 6)            // ND → BRC: 9 of 10 km on the GER board; boundary not in net
  close(rows.find(e => e.board === 'division').net, 1)     // ND 8 → BRC 9
})

test('report date: a piece ending after midnight belongs to the next day', () => {
  const r = run('19017', [at('BH', 1, 1420, 1425, 0, 1), at('ST', 1, 1470, null, 5, null)])
  const rows = boardLoss({ runs: [r] }, ctx)
  close(rows.find(e => e.board === 'division').net, 1) // halt at BH before midnight only
  assert.equal(rows.find(e => e.board === 'division').pieces.length, 1)
})

test('table, trains behind a row, filters and the net shown in the Yesterday list', () => {
  const rows = boardLoss({ runs: [
    run('19003', [at('BRC', 1, 595, 600, 0), at('BH', 1, 690, 692, 11)]),
    run('12009', [at('BRC', 1, 595, 600, 10), at('BH', 1, 690, 692, -1, -1)], 'SHT'),
    run('69101', [at('BH', 1, null, 600, null, 0), at('ST', 1, 650, null, 2, null)], 'MEMU')
  ] }, ctx)
  const t = boardTable(rows), st = t.boards.find(b => b.id === 'group-1')
  assert.equal(st.trains, 3)
  close(st.lost, 8); close(st.made, 6); close(st.net, 2)
  assert.equal(st.losing, 1)
  close(st.estimatedShare, 12 / 14)
  assert.equal(boardTable(rows, { group: 'local' }).boards.find(b => b.id === 'group-1').trains, 1)
  assert.deepEqual(boardTrains(rows, 'group-1').map(e => e.n), ['19003', '69101', '12009'])
  assert.deepEqual(boardTrains(rows, '').map(e => e.n), ['19003', '69101', '12009'])
  close(netIndex(rows).get('19003|2026-12-17|group-2'), 5)
})

// ---------------------------------------------------------------- real data
const real = context(JSON.parse(readFileSync(new URL('./board-distances.json', import.meta.url), 'utf8')),
  JSON.parse(readFileSync(new URL('./exit-distances.json', import.meta.url), 'utf8')))
const dir = new URL('./docs/actuals/', import.meta.url)
const reports = readdirSync(dir).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))

test('rule 1: pieces add up exactly to the total change for every train in docs/actuals', () => {
  let n = 0
  for (const r of reports) for (const x of r.runs) {
    const s = trainPieces(x, real).filter(p => p.kind !== 'boundary').reduce((a, p) => a + p.minutes, 0)
    assert.ok(Math.abs(s - totalChange(x)) < 1e-9, `${x.n} ${x.start}: ${s} vs ${totalChange(x)}`)
    n++
  }
  assert.ok(n > 1000)
})

test('acceptance: 12934 on 2026-12-17 gives GER +0.2, BRC +2.5, ST +4.3, total +7.0', () => {
  const report = JSON.parse(readFileSync(new URL('./test-fixtures/actuals-2026-12-17.json', import.meta.url), 'utf8')) // frozen copy: docs/actuals changes daily
  const rows = boardLoss({ runs: report.runs.filter(x => x.n === '12934') }, real)
  const net = b => rows.find(e => e.board === b).net
  for (const [b, v] of [['group-3', 0.2], ['group-2', 2.5], ['group-1', 4.3], ['division', 7.0]])
    assert.ok(Math.abs(net(b) - v) <= 0.5, `${b}: ${net(b)} vs ${v}`)
})
