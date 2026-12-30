import test from 'node:test'
import assert from 'node:assert/strict'
import { wakeAt } from '../src/controls/motion/mint-hand.ts'
import { paperGesture, workTime } from '../src/controls/motion/work-motion.ts'

test('a wake follows the path at any frame rate, bounded in length and time', () => {
  const path = (distance) => [
    { x: 0, y: 10 },
    { x: distance, y: 10 },
    { x: distance, y: 10 }
  ]
  assert.deepEqual(wakeAt(path(24), 0.4, workTime), [])
  const trail = wakeAt(path(1600), 0.4, workTime)
  assert.ok(trail.length > 1)
  assert.equal(trail[0].x, 1280)
  assert.equal(trail.at(-1).x, 1280 - 116)
  assert.deepEqual(wakeAt(path(1600), 0.75, workTime), [])
})
test('the carried paper stretches, lands and comes fully to rest', () => {
  const from = { left: 0, top: 0, width: 320, height: 150 }
  const poses = paperGesture(from, { ...from, left: 510 }, false, false)
  const scales = poses.map((p) =>
    p.paper.transform.split('scale(')[1].slice(0, -1).split(',').map(Number)
  )
  assert.ok(scales.some(([x, y]) => x > 1.05 && y < 1))
  assert.ok(scales.slice(-7).some(([x, y]) => x > 1 && y < 0.97))
  assert.deepEqual(scales.at(-1), [1, 1])
  assert.deepEqual(
    wakeAt(
      poses.map((p) => p.at),
      1,
      workTime
    ),
    []
  )
})
