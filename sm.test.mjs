import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LIVE_API_BASE_URL, STATIONS,
  apiBase, classifyDelay, effectiveTimes,
  filterStationBoard, filterApproaching, lookupTrains,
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
