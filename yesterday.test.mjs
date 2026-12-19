// node --test yesterday.test.mjs — "Yesterday" running position, fictional fixtures only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { band, categoryGroup, entries, table, trainsIn, exitPoint, startPoint, punctualityEntries, punctuality, punctualityTrains } from './yesterday.js'

// [code, inDivision, schArr, schDep, actArr, actDep, arrDelay, depDelay]
const stop = (code, inDiv, t, arrDelay, depDelay = arrDelay) => [code, inDiv, t, t + 2, null, null, arrDelay, depDelay]
const run = (n, cat, stops, status = 'completed') => ({ n, start: '2026-12-17', name: 'TEST ' + n, cat, status, stops })
const report = runs => ({ meta: { date: '2026-12-17' }, runs })

test('bands: right time is 0 minutes late or less', () => {
  assert.equal(band(0), 'right')
  assert.equal(band(-4), 'right')
  assert.equal(band(1), 'late-10')
  assert.equal(band(10), 'late-10')
  assert.equal(band(11), 'late-30')
  assert.equal(band(30), 'late-30')
  assert.equal(band(31), 'late-31')
  assert.equal(band(null), 'no-report')
})

test('category codes map to the app colour groups', () => {
  assert.equal(categoryGroup('RAJ'), 'premium')
  assert.equal(categoryGroup('VNDB'), 'premium')
  assert.equal(categoryGroup('MEX'), 'express')
  assert.equal(categoryGroup('SUF'), 'express')
  assert.equal(categoryGroup('MEMU'), 'local')
  assert.equal(categoryGroup(''), 'unknown')
})

test('a through train is banded at its last halt on each board and in the division', () => {
  const r = report([run('19001', 'MEX', [
    stop('VAPI', 0, 300, 1),
    stop('ST', 1, 360, 2), stop('BH', 1, 420, 5),
    stop('BRC', 1, 480, 12),
    stop('ANND', 1, 540, 20), stop('GER', 1, 600, 25),
    stop('ADI', 0, 630, 26)
  ])])
  const e = entries(r)
  const st = e.find(x => x.board === 'group-1'), brc = e.find(x => x.board === 'group-2')
  const ger = e.find(x => x.board === 'group-3'), div = e.find(x => x.board === 'division')
  assert.deepEqual([st.exit, st.exitDelay, st.band, st.change], ['BH', 5, 'late-10', 3])
  assert.deepEqual([brc.exit, brc.band, brc.change], ['BRC', 'late-30', null])
  assert.deepEqual([ger.entry, ger.exit, ger.band, ger.change], ['ANND', 'GER', 'late-30', 5])
  assert.deepEqual([div.entry, div.exit, div.exitDelay, div.band], ['ST', 'GER', 25, 'late-30'])
  assert.equal(div.direction, 'DOWN')
  assert.equal(e.some(x => ['VAPI', 'ADI'].includes(x.exit)), false)
})

test('no reported time at the last halt is no report, never right time', () => {
  const r = report([run('59001', 'PAS', [stop('BRC', 1, 400, 0), stop('ANND', 1, 460, null)])])
  const div = entries(r).find(x => x.board === 'division')
  assert.equal(div.band, 'no-report')
})

test('cancelled runs and halts that fall on another date are left out', () => {
  const r = report([
    run('12001', 'SHT', [stop('BRC', 1, 600, 0)], 'cancelled'),
    run('12003', 'SHT', [stop('BRC', 1, 1500, 3)])
  ])
  assert.equal(entries(r).length, 0)
})

test('a single halt in the division takes its direction from the train number', () => {
  const r = report([run('12902', 'SUF', [stop('ADI', 0, 300, 0), stop('BRC', 1, 400, 4), stop('ST', 0, 520, 6)])])
  const div = entries(r).find(x => x.board === 'division')
  assert.equal(div.direction, 'UP')
})

test('table counts, filters and the trains behind a cell', () => {
  const r = report([
    run('12951', 'RAJ', [stop('ST', 1, 100, 0), stop('BRC', 1, 200, 0)]),
    run('19002', 'MEX', [stop('BRC', 1, 300, 15), stop('ST', 1, 420, 40)]),
    run('69101', 'MEMU', [stop('BRC', 1, 500, 2), stop('ANND', 1, 560, 4)])
  ])
  const e = entries(r)
  const t = table(e)
  assert.deepEqual([t.division.total, t.division.right, t.division['late-10'], t.division['late-31']], [3, 1, 1, 1])
  assert.equal(table(e, { group: 'premium' }).division.total, 1)
  assert.equal(table(e, { direction: 'UP' }).division.total, 1)
  assert.deepEqual(trainsIn(e, '', 'late-31').map(x => x.n), ['19002'])
  assert.deepEqual(trainsIn(e, '').map(x => x.n), ['19002', '69101', '12951'])
})

// ---------------------------------------------------------------- division exit and right-time start
// Fictional track distances: BRC is 100 km from GER, ADI 20 km beyond GER.
const DIST = { inside: { BRC: { ST: 130, GER: 100, GDA: 75 }, ND: { GER: 30, ST: 180, GDA: 95 } },
  outside: { ADI: ['GER', 20], MMCT: ['ST', 260], DHD: ['GDA', 75] } }
// Stop with explicit scheduled times: [code, in, schArr, schDep, actArr, actDep, arrDelay, depDelay]
const at = (code, inDiv, arr, dep, arrDelay, depDelay = arrDelay) => [code, inDiv, arr, dep, null, null, arrDelay, depDelay]
const exitOf = (stops, n = '19001') => exitPoint(run(n, 'MEX', stops), DIST)

test('exit: a train ending inside the division is measured at its terminal on arrival', () => {
  const x = exitOf([at('ST', 1, 300, 305, 4, 6), at('BRC', 1, 420, null, 9, null)])
  assert.deepEqual([x.at, x.exit, x.kind, x.delay, x.band], ['terminal', 'BRC', 'measured', 9, 'late-10'])
})

test('exit: a halt at ST, GER or GDA is measured on departure, else arrival', () => {
  let x = exitOf([at('BRC', 1, 300, 305, 0), at('GER', 1, 400, 402, 3, 5), at('ADI', 0, 420, 430, 6)])
  assert.deepEqual([x.at, x.exit, x.kind, x.delay], ['exit-halt', 'GER', 'measured', 5])
  x = exitOf([at('BRC', 1, 300, 305, 0), at('GDA', 1, 380, 382, 2, null), at('DHD', 0, 450, 452, 4)])
  assert.deepEqual([x.exit, x.kind, x.delay], ['GDA', 'measured', 2])
})

test('exit: a halt at the exit with no reported time is no report, not estimated', () => {
  const x = exitOf([at('BRC', 1, 300, 305, 0), at('ST', 1, 430, 435, null, null), at('UDN', 0, 445, 446, 8)])
  assert.deepEqual([x.exit, x.kind, x.delay, x.band], ['ST', 'no-report', null, 'no-report'])
})

test('exit: without a halt at the exit, delay is interpolated in proportion to scheduled time', () => {
  // BRC dep 600 (+10), ADI arr 720 (+22); GER is 100 of 120 km, so 5/6 of the 120 minutes
  const x = exitOf([at('BRC', 1, 595, 600, 8, 10), at('ADI', 0, 720, 725, 22)])
  assert.deepEqual([x.at, x.exit, x.kind, x.via], ['pass', 'GER', 'estimated', 'BRC→ADI'])
  assert.equal(x.delay, 20)                 // 10 + 12 × 5/6
  assert.equal(x.time, 700)                 // scheduled exit time 600 + 120 × 5/6
  const r = exitOf([at('ND', 1, 595, 600, 1, 1), at('ADI', 0, 660, 662, 4)]) // 1 + 3 × 30/50 = 2.8
  assert.equal(r.delay, 3)
})

test('exit: no estimate when a delay at either side is missing', () => {
  assert.equal(exitOf([at('BRC', 1, 595, 600, null, null), at('ADI', 0, 720, 725, 22)]).kind, 'no-report')
  assert.equal(exitOf([at('BRC', 1, 595, 600, 5), at('ADI', 0, 720, 725, null, null)]).kind, 'no-report')
})

test('exit: no estimate across a scheduled gap of more than 3 hours', () => {
  const x = exitOf([at('BRC', 1, 595, 600, 5), at('MMCT', 0, 960, null, 40)]) // 6 h gap
  assert.deepEqual([x.exit, x.kind, x.delay], ['ST', 'long-gap', null])
  assert.equal(exitOf([at('BRC', 1, 595, 600, 5), at('ADI', 0, 780, 785, 9)]).kind, 'estimated') // exactly 3 h
})

test('exit: a branch exit or unknown outside station is unresolved and named by its route', () => {
  let x = exitOf([at('MTSI', 1, 595, 600, 5), at('ABRV', 0, 640, 642, 7)])
  assert.deepEqual([x.exit, x.kind, x.via], [null, 'unresolved', 'MTSI→ABRV'])
  x = exitOf([at('BRC', 1, 595, 600, 5), at('ADI', 0, 610, 612, 7)]) // 120 km in 10 min: not this route
  assert.equal(x.kind, 'unresolved')
})

test('exit: a run that stops inside with a scheduled departure and no next halt is incomplete', () => {
  assert.equal(exitOf([at('ST', 1, 300, 305, 0), at('BRC', 1, 420, 425, 3)]).kind, 'incomplete')
})

test('start: right time only for trains whose origin is inside the division', () => {
  assert.deepEqual(startPoint(run('69101', 'MEMU', [at('BRC', 1, null, 400, null, 0), at('ANND', 1, 440, null, 3)])),
    { origin: 'BRC', time: 400, kind: 'measured', delay: 0 })
  assert.equal(startPoint(run('69101', 'MEMU', [at('BRC', 1, null, 400, null, 4)])).delay, 4)
  assert.equal(startPoint(run('69101', 'MEMU', [at('BRC', 1, null, 400, null, null)])).kind, 'no-report')
  assert.equal(startPoint(run('19001', 'MEX', [at('UDN', 0, null, 300, null, 0), at('ST', 1, 310, 315, 0)])), null)
  assert.equal(startPoint(run('19001', 'MEX', [at('ST', 1, 310, 315, 0)])), null) // arrives there: not its origin
})

test('a train that starts and ends inside counts in both, on the report date only', () => {
  const r = report([
    run('69111', 'MEMU', [at('BRC', 1, null, 400, null, -1), at('ANND', 1, 450, null, 2)]),
    run('69113', 'MEMU', [at('BRC', 1, null, 1430, null, 0), at('ANND', 1, 1480, null, 2)]), // ends after midnight
    run('12009', 'SHT', [at('BRC', 1, null, 400, null, 0)], 'cancelled')
  ])
  const e = punctualityEntries(r, DIST)
  assert.deepEqual(e.map(x => `${x.n}:${x.list}`).sort(), ['69111:exit', '69111:start', '69113:start'])
  assert.equal(e.find(x => x.n === '69111' && x.list === 'start').band, 'right')
})

test('exit RT: combined figure, measured and estimated apart, not counted and unresolved routes', () => {
  const r = report([
    run('19001', 'MEX', [at('BRC', 1, 595, 600, 0), at('GER', 1, 690, 692, 0), at('ADI', 0, 710, 712, 1)]),  // measured RT
    run('19003', 'MEX', [at('BRC', 1, 595, 600, 0), at('ST', 1, 690, 692, 12), at('UDN', 0, 700, 701, 12)]), // measured late
    run('12901', 'SUF', [at('BRC', 1, 595, 600, -2), at('ADI', 0, 720, 725, -1)]),                        // estimated RT (−1.2)
    run('12903', 'SUF', [at('BRC', 1, 595, 600, 5), at('ADI', 0, 720, 725, 10)]),                         // estimated late
    run('59001', 'PAS', [at('MTSI', 1, 595, 600, 5), at('ABRV', 0, 640, 642, 7)]),                        // unresolved
    run('59003', 'PAS', [at('MTSI', 1, 795, 800, 5), at('ABRV', 0, 840, 842, 7)]),                        // unresolved
    run('12951', 'RAJ', [at('BRC', 1, 595, 600, 5), at('MMCT', 0, 960, null, 40)]),                       // long gap
    run('69101', 'MEMU', [at('BRC', 1, null, 300, null, 0), at('ANND', 1, 350, null, null)])              // start RT, exit no report
  ])
  const e = punctualityEntries(r, DIST), p = punctuality(e)
  // Headline with estimates (ESTIMATES_IN_HEADLINE true after validation) and without them
  assert.deepEqual([p.exit.right, p.exit.valid, p.exit.withEstimates], [2, 4, true])
  const apart = punctuality(e, { withEstimates: false }).exit
  assert.deepEqual([apart.right, apart.valid, apart.withEstimates], [1, 2, false])
  assert.deepEqual(p.exit.measured, { right: 1, valid: 2 })
  assert.deepEqual(p.exit.estimated, { right: 1, valid: 2 })
  assert.equal(p.exit.notCounted, 4)
  assert.deepEqual(p.exit.reasons, { 'no-report': 1, 'long-gap': 1, unresolved: 2, incomplete: 0 })
  assert.deepEqual(p.exit.unresolved, [['MTSI→ABRV', 2]])
  assert.deepEqual(p.start, { right: 1, valid: 1, noReport: 0 })
  assert.deepEqual(punctuality(e, { group: 'local' }).exit.valid, 0)
  assert.equal(punctuality(e, { group: 'express' }).exit.valid, 4)
  assert.equal(punctuality(e, { group: 'express', withEstimates: false }).exit.valid, 2)
  assert.deepEqual(punctualityTrains(e, 'exit', { kind: 'estimated' }).map(x => x.n), ['12903', '12901'])
  assert.equal(punctualityTrains(e, 'exit', { kind: '-estimated' }).some(x => x.kind === 'estimated'), false)
  const up = punctuality(e, { direction: 'UP' }).exit // only 19003 runs BRC → ST
  assert.deepEqual([up.valid, up.measured.valid, up.notCounted], [1, 1, 0])
  const list = punctualityTrains(e, 'exit')
  assert.deepEqual(list.slice(0, 2).map(x => [x.n, x.delay, x.kind]), [['19003', 12, 'measured'], ['12903', 9, 'estimated']])
  assert.equal(list.at(-1).delay, null)
})
