import test from 'node:test'
import assert from 'node:assert/strict'
import { MONITORING_GROUPS } from './network-config.js'
import { classifyDelay } from './live.js'

test('four monitoring groups are distinct and use ANND for Cambay', () => {
  assert.equal(MONITORING_GROUPS.length, 4)
  assert.equal(MONITORING_GROUPS[2].stations.includes('ANND'), true)
  assert.equal(MONITORING_GROUPS[2].stations.includes('ANN'), false)
  assert.deepEqual(MONITORING_GROUPS.map(g=>g.name),['ST Board','BRC Board','GER Board','GDA Board'])
})

test('division status buckets reconcile without overlap arithmetic', () => {
  const statuses = ['right', 'late-10', 'late-30', 'late-31', 'no-report']
  const reports = [-2, 0, 1, 10, 11, 30, 31]
  const bucket = Object.fromEntries(statuses.map(s => [s, 0]))
  for (const delay of reports) {
    const status = classifyDelay({ latest: { delay } })
    bucket[status]++
  }
  assert.equal(Object.values(bucket).reduce((a, b) => a + b, 0), reports.length)
  assert.equal(bucket.right, 2)
  assert.equal(bucket['late-10'], 2)
  assert.equal(bucket['late-30'], 2)
  assert.equal(bucket['late-31'], 1)
})
