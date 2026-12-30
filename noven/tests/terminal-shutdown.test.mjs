/** Observe exit ordering without sending signals to the host. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { terminateDescendantSnapshotWithVerdict } from '../src/backend/engineering/orca/pty-descendant-exit-verification.ts'

test('each command gets time to save after its first confirmed signal even if inspecting the process table was slow', async t => {
  const capturedAtMs = Date.now()
  let now = capturedAtMs
  t.mock.method(Date, 'now', () => now)
  const first = { pid: 81, ppid: 79, pgid: 81, startedAt: new Date(now - 5000).toISOString() }
  const second = { ...first, pid: 82, ppid: 81 }
  const signals = []
  const observations = [[first], [first, second]]
  const result = await terminateDescendantSnapshotWithVerdict({
    descendants: [first, second], rootPgid: 79, capturedAtMs
  }, {
    readTable: async () => {
      now += 220
      return { rows: observations.shift() ?? [], capturedAtMs: now }
    },
    sendSignal: (pid, signal) => signals.push([pid, signal]),
    requireIdentityBeforeSignal: true, keepAlive: true, graceMs: 150, verifyMs: 1500
  })
  assert.equal(result, 'exited')
  assert.deepEqual(signals, [[81, 'SIGTERM'], [82, 'SIGTERM'], [81, 'SIGKILL']])
})
