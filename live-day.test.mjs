// node --test live-day.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { eventsToReport, DIVISION_CODES } from './live-day.js'
import { entries, table, punctualityEntries, punctuality } from './yesterday.js'
import { shiftReport } from './daily-report.js'

const ev = (n, station, status, sa, aa, sd, ad) => ({ trainNumber: n, trainName: 'T' + n, station, status,
  scheduledArrival: sa && '2026-12-20T' + sa + '+05:30', actualArrival: aa && '2026-12-20T' + aa + '+05:30',
  scheduledDeparture: sd && '2026-12-20T' + sd + '+05:30', actualDeparture: ad && '2026-12-20T' + ad + '+05:30' })
const payload = { date: '2026-12-20', stations: ['BRC', 'ANND', 'BH', 'GDA', 'PRTN', 'EKNR', 'ST', 'ADI'], events: [
  ev('12934', 'BH', 'Departed', '07:00', '07:10', '07:02', '07:12'),
  ev('12934', 'BRC', 'Departed', '06:23', '06:30', '06:28', '06:35'),
  ev('12934', 'ST', 'Arrived', '08:00', '08:20', '08:05', null),
  ev('22222', 'ADI', 'Departed', null, null, '09:00', '09:05'),
  ev('22222', 'ANND', 'Departed', '10:00', '10:00', '10:02', '10:02'),
  ev('33333', 'ADI', 'Arrived', '11:00', '11:00', null, null),
  ev('44444', 'BRC', 'Cancelled', '11:00', null, '11:05', null),
  { trainNumber: 'x', station: 'BRC' }
] }
const NOW = Date.parse('2026-12-20T10:34:00+05:30')

test('boards: ST inside the division (ST board boundary), ADI outside', () => {
  assert.ok(DIVISION_CODES.has('ST') && DIVISION_CODES.has('GDA') && DIVISION_CODES.has('GER') && !DIVISION_CODES.has('ADI'))
})

test('day log → daily-records shape: stops in time order, minutes from 00:00 IST, delays', () => {
  const r = eventsToReport(payload, { trains: { 12934: { name: 'KARNAVATI', cat: 'SF' } }, now: NOW })
  assert.deepEqual(r.runs.map(x => x.n), ['12934', '22222'], 'ADI only is outside; cancelled and bad rows dropped')
  const k = r.runs[0]
  assert.deepEqual([k.name, k.cat, k.start, k.status], ['KARNAVATI', 'SF', '2026-12-20', 'running'])
  assert.deepEqual(k.stops, [['BRC', 1, 383, 388, 390, 395, 7, 7], ['BH', 1, 420, 422, 430, 432, 10, 10], ['ST', 1, 480, 485, 500, null, 20, null]])
  assert.deepEqual(r.runs[1].stops[0], ['ADI', 0, null, 540, null, 545, null, 5])
  assert.deepEqual([r.meta.date, r.meta.live, r.meta.partial, r.meta.runs], ['2026-12-20', true, true, 2])
  assert.throws(() => eventsToReport({ date: 'x', events: [] }), /could not be read/)
})

test('the existing report pipeline runs on it, shift by shift', () => {
  const r = eventsToReport(payload, { now: NOW })
  const div = table(entries(r)).division
  assert.equal(div.total, 2)
  // 12934's last halt inside is ST at 08:05 and 22222's is ANND at 10:02: both shift 2.
  assert.deepEqual([1, 2, 3].map(s => shiftReport(r, s).runs.length), [0, 2, 0])
  const p = punctuality(punctualityEntries(r, {}))
  assert.ok(p.exit && p.start)
})
