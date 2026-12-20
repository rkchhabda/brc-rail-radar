// node --test daily-report.test.mjs — Daily division report. Fictional fixtures plus a check that
// the report figures match the Yesterday view (yesterday.js / board-loss.js) exactly for every date
// in docs/actuals, including 2026-12-17.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { MONITORING_GROUPS } from './network-config.js?v=lines1'
import { entries as directEntries, table as directTable, punctuality as directPunctuality } from './yesterday.js'
import { boardLoss as directBoardLoss, boardTable as directBoardTable, context as directContext } from './board-loss.js'
import {
  bandTable, punctuality, punctualityEntries, boardLoss, boardTable, context,
  buildDailyReport, buildDailyReportCSV, topLostTrains, BAND_LABEL, GROUP_ORDER
} from './daily-report.js?v=d1'

// [code, inDivision, schArr, schDep, actArr, actDep, arrDelay, depDelay]
const stop = (code, inDiv, t, arrDelay, depDelay = arrDelay) => [code, inDiv, t, t + 2, null, null, arrDelay, depDelay]
const run = (n, cat, stops, status = 'completed') => ({ n, start: '2026-12-17', name: 'TEST ' + n, cat, status, stops })
const report = (meta, runs) => ({ meta: { date: '2026-12-17', provisional: true, source: 'src', licence: 'CC BY 4.0',
  attribution: 'attrib', files: ['2026-12-17.parquet'], built_at: '2026-12-18T08:00:00+05:30', runs: 3, ...meta }, runs })

const at = (code, inDiv, arr, dep, arrDelay, depDelay = arrDelay) => [code, inDiv, arr, dep, null, null, arrDelay, depDelay]
const DIST = { inside: { BRC: { ST: 130, GER: 100, GDA: 75 } }, outside: { ADI: ['GER', 20] } }

test('BAND_LABEL maps bands to TR / 1–10 / 11–30 / >30 / NR', () => {
  assert.equal(BAND_LABEL.right, 'TR')
  assert.equal(BAND_LABEL['late-10'], '1–10')
  assert.equal(BAND_LABEL['late-30'], '11–30')
  assert.equal(BAND_LABEL['late-31'], '>30')
  assert.equal(BAND_LABEL['no-report'], 'NR')
})

test('header: date, provisional flag, source, attribution, files, build time, run count', () => {
  const d = buildDailyReport(report({}, [run('12901', 'MEX', [stop('BRC', 1, 400, 0)])]), [], [], [])
  assert.equal(d.date, '2026-12-17')
  assert.equal(d.provisional, true)
  assert.equal(d.source, 'src')
  assert.equal(d.attribution, 'attrib')
  assert.deepEqual(d.files, ['2026-12-17.parquet'])
  assert.equal(d.builtAt, '2026-12-18T08:00:00+05:30')
  assert.equal(d.runs, 3)
})

test('header: non-provisional date and missing meta are handled', () => {
  const d = buildDailyReport({ meta: { date: '2026-12-16', runs: 0 } }, [], [], [])
  assert.equal(d.provisional, false)
  assert.equal(d.files.length, 0)
  assert.equal(d.builtAt, '')
})

test('division summary matches punctuality() and table() exactly (fixture)', () => {
  const runs = [
    run('12901', 'RAJ', [stop('ST', 1, 100, 0), stop('BRC', 1, 200, 0), stop('ANND', 1, 300, 40)]),
    run('19002', 'MEX', [stop('BRC', 1, 300, 15), stop('ST', 1, 420, 40)]),
    run('69101', 'MEMU', [stop('BRC', 1, 500, 2), stop('ANND', 1, 560, 4)])
  ]
  const entriesList = directEntries(report({}, runs))
  const punctList = punctualityEntries(report({}, runs), DIST)
  const d = buildDailyReport(report({}, runs), entriesList, punctList, [])

  const directP = directPunctuality(punctList)
  assert.equal(d.exit.right, directP.exit.right)
  assert.equal(d.exit.valid, directP.exit.valid)
  assert.equal(d.exit.measured.right, directP.exit.measured.right)
  assert.equal(d.exit.estimated.right, directP.exit.estimated.right)
  assert.equal(d.start.right, directP.start.right)
  assert.equal(d.start.valid, directP.start.valid)

  const directT = directTable(entriesList)
  assert.deepEqual(d.divisionRow.total, directT.division.total)
  assert.equal(d.divisionRow.TR, directT.division.right)
  assert.equal(d.divisionRow['1–10'], directT.division['late-10'])
  assert.equal(d.divisionRow['11–30'], directT.division['late-30'])
  assert.equal(d.divisionRow['>30'], directT.division['late-31'])
  assert.equal(d.divisionRow.NR, directT.division['no-report'])
  assert.equal(d.divisionRow.valid, directT.division.total - directT.division['no-report'])

  // per-board bands
  for (const b of d.boardBands) {
    const dd = directT.boards.find(x => x.id === b.id)
    assert.ok(dd, b.id)
    assert.equal(b.TR, dd.right)
    assert.equal(b.NR, dd['no-report'])
    assert.equal(b.total, dd.total)
  }
})

test('time lost by board matches boardTable() exactly (fixture)', () => {
  const unitKm = Object.fromEntries(MONITORING_GROUPS.flatMap(g => g.paths.flatMap(p => p.slice(1).map((c, i) => [[p[i], c].sort().join('-'), 1]))))
  const ctx = directContext({ km: unitKm }, { inside: { ND: { GER: 3 }, BRC: { ST: 4 } }, outside: { ADI: ['GER', 1] } })
  const runs = [
    run('19003', [at('BRC', 1, 595, 600, 0), at('BH', 1, 690, 692, 11)]),
    run('12009', [at('BRC', 1, 595, 600, 10), at('BH', 1, 690, 692, -1, -1)], 'SHT')
  ]
  const lossList = directBoardLoss(report({}, runs), ctx)
  const d = buildDailyReport(report({}, runs), [], [], lossList)

  const direct = directBoardTable(lossList)
  for (const b of d.lossBoards) {
    const dd = direct.boards.find(x => x.id === b.id)
    assert.ok(dd, b.id)
    assert.equal(b.lost, dd.lost)
    assert.equal(b.made, dd.made)
    assert.equal(b.net, dd.net)
    assert.equal(b.losing, dd.losing)
  }
  assert.equal(d.divisionLoss.net, direct.division.net)
  assert.equal(d.divisionLoss.lost, direct.division.lost)
  assert.equal(d.divisionLoss.made, direct.division.made)
})

test('topLostTrains: only division losers, most lost first, capped at 10, board where lost most', () => {
  const unitKm = Object.fromEntries(MONITORING_GROUPS.flatMap(g => g.paths.flatMap(p => p.slice(1).map((c, i) => [[p[i], c].sort().join('-'), 1]))))
  const ctx = directContext({ km: unitKm }, { inside: { ND: { GER: 3 }, BRC: { ST: 4 } }, outside: {} })
  const mk = (n, boardNet) => run(n, 'MEX', [at('BRC', 1, 595, 600, 0), at('BH', 1, 690, 692, boardNet)])
  const runs = [mk('100', 12), mk('101', 15), mk('102', 3), mk('103', -2)]
  const lossList = directBoardLoss(report({}, runs), ctx)
  const top = topLostTrains(lossList, 10)
  assert.equal(top.length, 3)
  assert.deepEqual(top.map(t => t.n), ['101', '100', '102'])
  assert.equal(top[0].divisionNet, 15)
  assert.ok(top[0].lostBoardNet > 0)
  assert.equal(top[2].divisionNet, 3)
})

test('topLostTrains: default limit is 10', () => {
  const unitKm = Object.fromEntries(MONITORING_GROUPS.flatMap(g => g.paths.flatMap(p => p.slice(1).map((c, i) => [[p[i], c].sort().join('-'), 1]))))
  const ctx = directContext({ km: unitKm }, { inside: {}, outside: {} })
  const runs = []
  for (let i = 0; i < 12; i++) runs.push(run(String(1000 + i), 'MEX', [at('BRC', 1, 595, 600, i), at('BH', 1, 690, 692, i + 5)]))
  const lossList = directBoardLoss(report({}, runs), ctx)
  assert.equal(topLostTrains(lossList).length, 10)
})

test('groupResults match per-group punctuality() calls', () => {
  const runs = [
    run('12901', 'RAJ', [stop('ST', 1, 100, 0), stop('BRC', 1, 200, 0)]),
    run('69101', 'MEMU', [stop('BRC', 1, 500, 2), stop('ANND', 1, 560, 4)])
  ]
  const punctList = punctualityEntries(report({}, runs), DIST)
  const d = buildDailyReport(report({}, runs), [], punctList, [])
  assert.deepEqual(GROUP_ORDER, ['premium', 'express', 'local', 'unknown'])
  for (const g of d.groupResults) {
    const dp = directPunctuality(punctList, { group: g.group })
    assert.equal(g.exit.right, dp.exit.right)
    assert.equal(g.exit.valid, dp.exit.valid)
    assert.equal(g.start.right, dp.start.right)
    assert.equal(g.start.valid, dp.start.valid)
    assert.ok(g.label)
  }
})

test('footnotes cover right time, NR, estimates and splits', () => {
  const d = buildDailyReport(report({}, []), [], [], [])
  assert.equal(d.footnotes.length, 5)
  const joined = d.footnotes.join(' ')
  assert.match(joined, /0 minutes late or less/)
  assert.match(joined, /NR .* never .* right time|never counted as right time/)
  assert.match(joined, /track distance/)
  assert.match(joined, /estimated split/)
})

test('CSV: UTF-8 BOM, header, quoted train numbers, rows correspond to lossList', () => {
  const unitKm = Object.fromEntries(MONITORING_GROUPS.flatMap(g => g.paths.flatMap(p => p.slice(1).map((c, i) => [[p[i], c].sort().join('-'), 1]))))
  const ctx = directContext({ km: unitKm }, { inside: { ND: { GER: 3 } }, outside: {} })
  const runs = [run('00123', 'MEX', [at('BRC', 1, 595, 600, 0), at('BH', 1, 690, 692, 11)])]
  const lossList = directBoardLoss(report({}, runs), ctx)
  const punctList = punctualityEntries(report({}, runs), DIST)
  const csv = buildDailyReportCSV(report({}, [], ), [], punctList, lossList)

  assert.equal(csv.charCodeAt(0), 0xFEFF) // UTF-8 BOM
  const body = csv.slice(1)
  const lines = body.trim().split('\n')
  assert.ok(lines[0].startsWith('Train,Start,Name,Category,Group,Direction,Board,'))
  assert.ok(lines[0].includes('Exit kind'), 'exit columns present')
  assert.ok(lines[0].includes('In top 10 division losers'))
  // leading-zero train number quoted as text
  assert.ok(lines[1].startsWith('"=""00123""",'), 'train number as Excel text: ' + lines[1])
  assert.ok(lines.length >= 2, 'header plus at least one data row')
})

// ---------------------------------------------------------------- real data: report matches the Yesterday view exactly
const realDistances = JSON.parse(readFileSync(new URL('./exit-distances.json', import.meta.url), 'utf8'))
const realBoardDistances = JSON.parse(readFileSync(new URL('./board-distances.json', import.meta.url), 'utf8'))
const realCtx = directContext(realBoardDistances, realDistances)
const dir = new URL('./docs/actuals/', import.meta.url)
const realReports = readdirSync(dir).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f))
  .map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))
assert.ok(realReports.length > 10, 'expected many actuals dates')

test('report figures match the Yesterday view for every date in docs/actuals', () => {
  let checked = 0
  for (const rep of realReports) {
    const entriesList = directEntries(rep)
    const punctList = punctualityEntries(rep, realDistances)
    const lossList = directBoardLoss(rep, realCtx)
    const d = buildDailyReport(rep, entriesList, punctList, lossList)

    const dp = directPunctuality(punctList)
    assert.equal(d.exit.right, dp.exit.right, `${rep.meta.date} exit right`)
    assert.equal(d.exit.valid, dp.exit.valid, `${rep.meta.date} exit valid`)
    assert.equal(d.exit.measured.right, dp.exit.measured.right, `${rep.meta.date} measured right`)
    assert.equal(d.exit.estimated.right, dp.exit.estimated.right, `${rep.meta.date} estimated right`)
    assert.equal(d.start.right, dp.start.right, `${rep.meta.date} start right`)
    assert.equal(d.start.valid, dp.start.valid, `${rep.meta.date} start valid`)

    const dt = directTable(entriesList)
    assert.equal(d.divisionRow.total, dt.division.total, `${rep.meta.date} division total`)
    assert.equal(d.divisionRow.TR, dt.division.right, `${rep.meta.date} division TR`)
    assert.equal(d.divisionRow.NR, dt.division['no-report'], `${rep.meta.date} division NR`)
    assert.equal(d.divisionRow.valid, dt.division.total - dt.division['no-report'], `${rep.meta.date} division valid`)

    const dl = directBoardTable(lossList)
    assert.equal(d.divisionLoss.net, dl.division.net, `${rep.meta.date} division loss net`)
    assert.equal(d.divisionLoss.lost, dl.division.lost, `${rep.meta.date} division loss lost`)
    assert.equal(d.divisionLoss.made, dl.division.made, `${rep.meta.date} division loss made`)

    for (const b of d.boardBands) {
      const dd = dt.boards.find(x => x.id === b.id)
      assert.ok(dd, `${rep.meta.date} board ${b.id}`)
      assert.equal(b.TR, dd.right, `${rep.meta.date} ${b.id} TR`)
      assert.equal(b.NR, dd['no-report'], `${rep.meta.date} ${b.id} NR`)
    }
    for (const b of d.lossBoards) {
      const dd = dl.boards.find(x => x.id === b.id)
      assert.ok(dd, `${rep.meta.date} loss board ${b.id}`)
      assert.equal(b.net, dd.net, `${rep.meta.date} ${b.id} net`)
    }
    checked++
  }
  assert.ok(checked > 10, `checked ${checked} dates`)
})

test('acceptance: 2026-12-17 report matches the Yesterday view (provisional date)', () => {
  const rep = JSON.parse(readFileSync(new URL('./test-fixtures/actuals-2026-12-17.json', import.meta.url), 'utf8')) // frozen copy: docs/actuals changes daily
  assert.ok(rep, '2026-12-17 actuals present')
  assert.equal(rep.meta.provisional, true, '17 Dec should be provisional')
  const entriesList = directEntries(rep)
  const punctList = punctualityEntries(rep, realDistances)
  const lossList = directBoardLoss(rep, realCtx)
  const d = buildDailyReport(rep, entriesList, punctList, lossList)

  const dp = directPunctuality(punctList)
  assert.equal(d.exit.right, dp.exit.right)
  assert.equal(d.exit.valid, dp.exit.valid)
  assert.equal(d.start.right, dp.start.right)
  assert.equal(d.start.valid, dp.start.valid)
  assert.equal(d.divisionRow.total, directTable(entriesList).division.total)
  assert.equal(d.divisionLoss.net, directBoardTable(lossList).division.net)
  assert.ok(d.top.length <= 10)
  assert.ok(Array.isArray(d.footnotes) && d.footnotes.length === 5)
})

test('top losers keep two runs of one train number apart', () => {
  const row = (start, board, net) => ({ n: '12009', start, name: 'X', cat: 'SUF', group: 'express', direction: 'DOWN', board, net })
  const top = topLostTrains([row('2026-12-16', 'division', 4), row('2026-12-16', 'group-1', 4),
    row('2026-12-17', 'division', 20), row('2026-12-17', 'group-2', 20)])
  assert.deepEqual(top.map(t => [t.start, t.divisionNet, t.lostBoard]), [['2026-12-17', 20, 'group-2'], ['2026-12-16', 4, 'group-1']])
})

// ---------------------------------------------------------------- shifts
import { SHIFTS, shiftOf, shiftReport } from './daily-report.js'
import { entries as dayEntries, table as dayTable } from './yesterday.js'

test('a run belongs to the shift of its last halt inside the division', () => {
  const run = stops => ({ n: '12934', start: '2026-12-17', stops })
  assert.equal(shiftOf(run([['ADI', 0, null, 300], ['BRC', 1, 470, 479], ['BH', 1, 530, 532], ['ST', 0, 600, null]])), 2)
  assert.equal(shiftOf(run([['BRC', 1, 470, 479], ['BH', 0, 530, 532]])), 1)
  assert.equal(shiftOf(run([['GDA', 1, 1000, null]])), 3)
  assert.equal(shiftOf(run([['ST', 0, 600, null]])), 0)
  assert.deepEqual(SHIFTS.map(s => s.label), ['00:00–08:00', '08:00–16:00', '16:00–24:00'])
})

test('real day (frozen 17 Dec): the three shifts add up to the whole day', () => {
  const rep = JSON.parse(readFileSync(new URL('./test-fixtures/actuals-2026-12-17.json', import.meta.url), 'utf8'))
  const whole = dayTable(dayEntries(rep)).division
  const parts = SHIFTS.map(s => shiftReport(rep, s.id))
  assert.ok(parts.every(p => p.runs.length > 0))
  for (const k of ['total', 'right', 'late-10', 'late-30', 'late-31', 'no-report'])
    assert.equal(parts.reduce((a, p) => a + dayTable(dayEntries(p)).division[k], 0), whole[k], k)
  const p2 = shiftReport(rep, 2)
  assert.equal(p2.meta.shift, 2); assert.equal(p2.meta.shiftLabel, '08:00–16:00'); assert.equal(p2.meta.runs, p2.runs.length)
  assert.equal(buildDailyReport(p2, dayEntries(p2), [], []).shift.label, '08:00–16:00')
  assert.equal(shiftReport(rep, 9), rep)
})
