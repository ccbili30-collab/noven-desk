import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captureTimeline } from './record-window.mjs'

test('a window transition holds the last received frame, never a future picture', () => {
  const list = captureTimeline([1000, 1013, 1084, 1205], 1975, 60)
  const files = list.trim().split('\n')
  assert.equal(files.length, 59)
  assert.equal(files[0], "file '0.jpg'")
  assert.equal(files[1], "file '1.jpg'")
  assert.equal(files[5], "file '1.jpg'")
  assert.equal(files[6], "file '2.jpg'")
  assert.equal(files[12], "file '2.jpg'")
  assert.equal(files[13], "file '3.jpg'")
  assert.equal(files.at(-1), "file '3.jpg'")
})

test('a long still has one duration and the final change survives immediate stop', () => {
  assert.equal(captureTimeline([500], 1500, 25), "file '0.jpg'\n".repeat(25))
  assert.equal(captureTimeline([500], 499, 60), "file '0.jpg'\n")
  assert.equal(captureTimeline([500, 535], 535, 25), "file '0.jpg'\nfile '1.jpg'\n")
  assert.equal(captureTimeline([500, 507, 514], 525, 60), "file '0.jpg'\nfile '2.jpg'\n")
})
