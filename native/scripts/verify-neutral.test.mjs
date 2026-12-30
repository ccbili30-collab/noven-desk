import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyApplicationArchive as verify } from './verify-neutral.mjs'

test('clean app inventory and repeat packaging', () => {
  verify(['/out', '/out/main/index.js', 'resources/app-icons', '/package.json'])
  for (const file of [
    '/dist/mac-arm64/Previous.app/Contents/MacOS/Previous',
    '/out/Previous.app',
    '/resources/archives/agent-session-domain.db-wal',
    '/out/data/auth.json',
    '/out/../.git/config',
    'resources\\user\\projects.json'
  ]) assert.throws(() => verify([file]), { message: /旧程序或个人资料/ })
})
