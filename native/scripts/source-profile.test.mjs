import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { profile } from './identity.mjs'
import { sourceEnvironment } from './source-profile.mjs'

test('changing an integration in the source window leaves the installed trial alone', () => {
  const home = mkdtempSync(join(tmpdir(), 'noven-source-'))
  try {
    const target = join(home, profile.home)
    const marker = 'openai-speech-token.enc'
    mkdirSync(target)
    writeFileSync(join(target, marker), 'installed')
    const inherited = {
      HOME: home, CFFIXED_USER_HOME: home, ORCA_USER_DATA_PATH: target,
      CODEX_HOME: join(home, '.codex'), NOVEN_DATA_ROOT: target, PATH: '/usr/bin:/bin'
    }
    const env = sourceEnvironment(inherited)
    assert.equal(inherited.HOME, home)
    assert.equal(env.ORCA_USER_DATA_PATH, join(home, 'Library/Application Support/Noven Source'))
    assert.equal(env.ORCA_DEV_USER_DATA_PATH, env.ORCA_USER_DATA_PATH)
    assert.equal(env.HOME, env.CFFIXED_USER_HOME)
    // Use a child process just like the actual stores that ask the OS for homedir().
    const script = [
      "const dir = require('node:path').join(require('node:os').homedir(), process.argv[1])",
      "require('node:fs').mkdirSync(dir, {recursive:true})",
      "require('node:fs').writeFileSync(require('node:path').join(dir,process.argv[2]), 'development')"
    ].join(';')
    execFileSync(process.execPath, ['-e', script, profile.home, marker], { env, cwd: env.HOME })
    assert.equal(readFileSync(join(target, marker), 'utf8'), 'installed')
    assert.equal(env.CODEX_HOME, undefined)
    assert.equal(env.NOVEN_DATA_ROOT, undefined)
    const restarted = sourceEnvironment(inherited)
    assert.equal(readFileSync(join(restarted.HOME, profile.home, marker), 'utf8'), 'development')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
