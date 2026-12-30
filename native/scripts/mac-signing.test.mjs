import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { profile } from './identity.mjs'
import { verifyRequirement } from './mac-signing.mjs'
import { replaceBuild } from './promote-mac.mjs'

const mac = { skip: process.platform !== 'darwin' }
function workspace(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'noven-signer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('matching the bundle identifier alone cannot authorize an ad hoc build', mac, (t) => {
  const file = join(workspace(t), 'test')
  copyFileSync('/usr/bin/true', file)
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '-i', profile.appId, file], { stdio: 'pipe' })
  assert.throws(() => verifyRequirement(file, profile.appId, '0'.repeat(40)), /固定签名/)
})

test('only a generated bundle with the expected owner can be replaced', mac, (t) => {
  const dir = workspace(t)
  const target = join(dir, profile.name + '.app')
  const candidate = join(dir, 'staging', profile.name + '.app')
  mkdirSync(join(target, 'Contents'), { recursive: true })
  mkdirSync(candidate, { recursive: true })
  const plist = join(target, 'Contents/Info.plist')
  writeFileSync(plist, JSON.stringify({ CFBundleIdentifier: 'example.other' }))
  assert.throws(() => replaceBuild(candidate, target), /其他应用/)
  assert(existsSync(plist))
  writeFileSync(plist, JSON.stringify({ CFBundleIdentifier: profile.appId }))
  replaceBuild(candidate, target)
  assert(existsSync(target))
  assert(!existsSync(candidate))
  assert(!existsSync(plist))
})
