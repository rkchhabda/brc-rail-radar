import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  LIVE_API_BASE_URL, STATIONS,
  apiBase, classifyDelay, effectiveTimes,
  filterStationBoard, filterApproaching, lookupTrains,
  buildStationCatalog, filterCatalog, buildStationSchedule,
  projectWaysideBoard, nearestAnchors,
  saveCache, loadCache,
} from './sm/sm-core.js'

const sampleTrains = [
  { trainNumber: '12951', trainName: 'RAJDHANI EXP', lastStation: 'BRC', status: 'Expected', scheduledArrival: '15:30', expectedArrival: '15:35', scheduledDeparture: '15:40', delayMinutes: 5, platform: '1' },
  { trainNumber: '19020', trainName: 'HW BDTS EXP', lastStation: 'BRC', status: 'Expected', scheduledArrival: '14:25', scheduledDeparture: '14:35', delayMinutes: 0, platform: '2' },
  { trainNumber: '12934', trainName: 'KARNAVATI EXP', lastStation: 'BRC', status: 'Departed', scheduledArrival: '13:10', actualArrival: '13:45', scheduledDeparture: '13:15', actualDeparture: '13:50', delayMinutes: 35, platform: '1' },
  { trainNumber: '69117', trainName: 'BRC-DHD MEMU', lastStation: 'BRC', status: 'Expected', scheduledDeparture: '14:10', delayMinutes: null },
  { trainNumber: '09185', trainName: 'MMCT CPA SPL', lastStation: 'BRC', status: 'Cancelled', scheduledArrival: '16:05', delayMinutes: null },
  { trainNumber: '12009', trainName: 'SHATABDI EXP', lastStation: 'ST', status: 'Departed', scheduledArrival: '10:00', actualArrival: '10:02', scheduledDeparture: '10:05', actualDeparture: '10:07', delayMinutes: 2 },
  { trainNumber: '12904', trainName: 'GOLDEN TEMPLE', lastStation: 'GDA', status: 'Expected', scheduledArrival: '14:50', delayMinutes: 42 },
  { trainNumber: '99999', trainName: 'OUTSIDE', lastStation: 'XYZ', status: 'Expected', scheduledArrival: '12:00', delayMinutes: 0 },
]

test('sm: apiBase restricts ?api= to localhost or off', () => {
  assert.equal(apiBase(''), LIVE_API_BASE_URL)
  assert.equal(apiBase('?api=off'), null)
  assert.equal(apiBase('?api=http://localhost:8000'), 'http://localhost:8000')
  assert.equal(apiBase('?api=http://127.0.0.1:8080/foo'), 'http://127.0.0.1:8080')
  assert.equal(apiBase('?api=https://evil.example'), LIVE_API_BASE_URL)
  assert.equal(apiBase('?api=not-a-url'), LIVE_API_BASE_URL)
})

test('sm: classifyDelay handles null, on-time, moderate, severe, and cancelled', () => {
  assert.deepEqual(classifyDelay({ status: 'Expected', delayMinutes: null }), { kind: 'unknown', label: 'Delay unknown' })
  assert.deepEqual(classifyDelay({ status: 'Expected', delayMinutes: 0 }), { kind: 'on-time', label: 'On Time' })
  assert.deepEqual(classifyDelay({ status: 'Expected', delayMinutes: 12 }), { kind: 'late-mod', label: '12m late' })
  assert.deepEqual(classifyDelay({ status: 'Expected', delayMinutes: 30 }), { kind: 'late-high', label: '30m late' })
  assert.deepEqual(classifyDelay({ status: 'Cancelled', delayMinutes: 15 }), { kind: 'cancelled', label: 'Cancelled' })
})

test('sm: effectiveTimes prefers actual, then expected, then ~TT+delay', () => {
  const actual = effectiveTimes(sampleTrains[2])
  assert.equal(actual.arrDisplay, '13:45')
  assert.equal(actual.depDisplay, '13:50')

  const expected = effectiveTimes(sampleTrains[0])
  assert.equal(expected.arrDisplay, '~15:35')
  assert.equal(expected.depDisplay, '~15:45')

  const noDelay = effectiveTimes(sampleTrains[3])
  assert.equal(noDelay.depDisplay, '—')
})

test('sm: filterStationBoard filters and sorts by effective ETA/ETD', () => {
  const all = filterStationBoard(sampleTrains, 'BRC', 'all')
  assert.deepEqual(all.map(t => t.trainNumber), ['12934', '69117', '19020', '12951', '09185'])

  const expected = filterStationBoard(sampleTrains, 'BRC', 'expected')
  assert.deepEqual(expected.map(t => t.trainNumber), ['69117', '19020', '12951'])

  const delayed = filterStationBoard(sampleTrains, 'BRC', 'delayed')
  assert.deepEqual(delayed.map(t => t.trainNumber), ['12934', '12951'])

  const done = filterStationBoard(sampleTrains, 'BRC', 'done')
  assert.deepEqual(done.map(t => t.trainNumber), ['12934'])
})

test('sm: filterApproaching excludes own station and unmonitored stations', () => {
  const all = filterApproaching(sampleTrains, 'BRC', 'ALL')
  assert.deepEqual(all.map(t => t.trainNumber), ['12009', '12904'])

  const onlyGda = filterApproaching(sampleTrains, 'BRC', 'GDA')
  assert.deepEqual(onlyGda.map(t => t.trainNumber), ['12904'])

  assert.equal(STATIONS.length, 8)
})

test('sm: lookupTrains matches numeric train numbers across all live trains', () => {
  assert.deepEqual(lookupTrains(sampleTrains, '129').map(t => t.trainNumber), ['12934', '12904', '12951'])
  assert.deepEqual(lookupTrains(sampleTrains, '69117').map(t => t.trainNumber), ['69117'])
  assert.deepEqual(lookupTrains(sampleTrains, ''), [])
})

test('sm: saveCache and loadCache support offline fallback safely', () => {
  const store = new Map()
  const storage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  }
  assert.equal(loadCache(storage), null)
  assert.equal(saveCache(storage, { lastSuccessfulSync: '2026-12-20T09:00:00Z', trains: sampleTrains }, 1700000000000), true)
  const loaded = loadCache(storage)
  assert.equal(loaded.savedAt, 1700000000000)
  assert.equal(loaded.payload.trains.length, sampleTrains.length)
  store.set('brc-sm-trains-cache-v1', '{broken json')
  assert.equal(loadCache(storage), null)
})

test('sm: loads all 94+ BRC stations from snapshot.json and supports instant search', () => {
  const snap = JSON.parse(readFileSync('./docs/snapshot.json', 'utf8'))
  const catalog = buildStationCatalog(snap)
  assert.ok(catalog.length >= 94, `expected >= 94 stations, got ${catalog.length}`)
  assert.equal(catalog.filter(s => s.isAnchor).length, 8)
  assert.ok(filterCatalog(catalog, 'AKV').some(s => s.code === 'AKV'))
  assert.ok(filterCatalog(catalog, 'drl').some(s => s.code === 'DRL'))
  assert.ok(filterCatalog(catalog, 'godhra').some(s => s.code === 'GDA'))
  assert.equal(filterCatalog(catalog, 'zzzz-no-such-station').length, 0)
})

test('sm: wayside board projects live ETA/ETD and separates stopping vs passing trains', () => {
  const snap = {
    stations: {
      BRC: [73.18, 22.31, 'Vadodara', 0, 'Surat – Bharuch – Vadodara'],
      AKV: [73.00, 21.62, 'Ankleshwar', 0, 'Surat – Bharuch – Vadodara'],
      BH:  [72.99, 21.70, 'Bharuch', 0, 'Surat – Bharuch – Vadodara'],
      ST:  [72.83, 21.20, 'Surat', 0, 'Surat – Bharuch – Vadodara'],
      GDA: [73.61, 22.77, 'Godhra', 0, 'Vadodara – Godhra'],
    },
    trains: {
      '19020': { name: 'HW BDTS EXP', category: 'Mail/Express' },
      '12951': { name: 'RAJDHANI EXP', category: 'Superfast' },
      '59124': { name: 'PASSENGER', category: 'Passenger' },
    },
    legs: [
      ['19020', 'BH', 'AKV', 57120, 57660, 120, 127, 1, 'AKV-BH', '', '', '', 'halt', 'TR'],
      ['12951', 'BH', 'AKV', 54000, 54600, 0,   127, 1, 'AKV-BH', '', '', '', 'pass', 'TR'],
      ['59124', 'AKV', 'ST', 59000, 61000, 0,   127, 1, 'AKV-ST', '', '', '', 'halt', 'TR'],
    ],
  }
  const sched = buildStationSchedule(snap, 'AKV', 127)
  assert.equal(sched.length, 3)
  const live = [
    { trainNumber: '19020', trainName: 'HW BDTS EXP', lastStation: 'BH', status: 'Expected', delayMinutes: 15 },
  ]
  const all = projectWaysideBoard(sched, live, 'all')
  assert.equal(all.length, 3)
  const t19020 = all.find(r => r.trainNumber === '19020')
  assert.equal(t19020.boardMode, 'projected')
  assert.equal(t19020.expectedArrival, '16:16')
  assert.equal(t19020.expectedDeparture, '16:18')
  assert.equal(t19020.isPass, false)

  const stopping = projectWaysideBoard(sched, live, 'stopping')
  assert.deepEqual(stopping.map(r => r.trainNumber), ['19020', '59124'])
  const passing = projectWaysideBoard(sched, live, 'passing')
  assert.deepEqual(passing.map(r => r.trainNumber), ['12951'])
  assert.equal(passing[0].boardMode, 'schedule')
  const delayed = projectWaysideBoard(sched, live, 'delayed')
  assert.deepEqual(delayed.map(r => r.trainNumber), ['19020'])

  const anchors = nearestAnchors(snap, 'AKV')
  assert.equal(anchors[0], 'BRC')
  assert.ok(anchors.slice(0, 3).includes('BH'))
  assert.ok(anchors.slice(0, 3).includes('ST'))
})
