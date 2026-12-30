import assert from 'node:assert/strict'
import test from 'node:test'
import { parseNetstatListeningOutput, parseLsofListeningOutput } from '../src/backend/engineering/orca/listeners.ts'
import { windowsFamily } from '../src/backend/engineering/windows-processes.ts'
import { isPrivateListener } from '../src/backend/engineering/preview-listeners.ts'

test('localized Windows TCP listeners include both families, never other connections', () => {
  const raw = [
    '  TCP    127.0.0.1:5913     0.0.0.0:0     侦听         32',
    '  TCP    [::1]:5913         [::]:0        ABHÖREN      33',
    '  TCP    [::1]:5913         [::1]:4971    CONNECTED    20',
    '  UDP    0.0.0.0:5913       *:*                        20',
    '  TCP    192.168.0.1:5094   0.0.0.0:0     LISTENING    32',
  ].join('\r\n')
  const rows = parseNetstatListeningOutput(raw)
  const table = [
    { pid: 31, ppid: 1 },
    { pid: 32, ppid: 31 },
    { pid: 33, ppid: 32 },
    { pid: 23, ppid: 20 },
  ]
  assert.equal(rows.length, 3)
  assert.equal(windowsFamily(31, [...table, { pid: 32, ppid: 23 }]).size, 0)
  assert.equal(windowsFamily(31, [...table, { pid: 1, ppid: 33 }]).size, 0)
  assert.ok(isPrivateListener(rows, 5913, windowsFamily(31, table)))
  assert.ok(!isPrivateListener(rows, 5913, windowsFamily(31, table.slice(0, 2))))
  assert.ok(!isPrivateListener(rows, 5913, windowsFamily(32, table.slice(2))))
  assert.ok(!isPrivateListener(rows, 5094, windowsFamily(31, table)))
})

test('local port checks require every owner, including a second address family', () => {
  const ports = parseLsofListeningOutput('p30\nn*:3500\np31\nn[::1]:3500\n')
  assert.equal(isPrivateListener(ports, 3500, new Set([30, 31])), true)
  assert.equal(isPrivateListener(ports, 3500, new Set([30])), false)
  assert.equal(isPrivateListener(ports, 3600, new Set([30])), false)
  assert.equal(isPrivateListener(parseLsofListeningOutput('n*:3500\n'), 3500, new Set([30])), false)
})
