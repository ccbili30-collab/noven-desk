import { verifyApplicationArchive, verifyNeutralBundle } from './verify-neutral.mjs'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { engine, profile } from './identity.mjs'
import { pinnedIdentity, verifyRequirement } from './mac-signing.mjs'

const app = resolve(process.argv[2] || join(engine, 'dist/mac-arm64', profile.name + '.app'))
const contents = join(app, 'Contents')
const resources = join(contents, 'Resources')
const temp = mkdtempSync(join(tmpdir(), 'noven-package-test-'))
try {
  verifyNeutralBundle(app)
  const readBundle = (path) =>
    JSON.parse(
      execFileSync('plutil', ['-convert', 'json', '-o', '-', join(path, 'Contents/Info.plist')])
    )
  function checkPrompts(info) {
    assert(
      info.CFBundleDisplayName?.startsWith(profile.name) ||
        info.CFBundleName?.startsWith(profile.name),
      'Unexpected helper name'
    )
    for (const [key, text] of Object.entries(info)) {
      if (key.endsWith('UsageDescription')) assert(!/\bOrca\b/i.test(text), key)
    }
  }
  const plist = readBundle(app)
  const signingID = pinnedIdentity()
  verifyRequirement(app, profile.appId, signingID)
  checkPrompts(plist)
  assert.equal(plist.CFBundleIdentifier, profile.appId)
  assert.equal(plist.CFBundleName, profile.name)
  assert.equal(plist.CFBundleExecutable, profile.name)
  assert.equal(plist.CFBundleShortVersionString, profile.version)
  assert.equal(plist.CFBundleURLTypes?.length ?? 0, 0)
  assert.equal(plist.CFBundleDocumentTypes?.length ?? 0, 0)
  const identities = new Set([plist.CFBundleIdentifier])
  for (const [helper, suffix] of [
    ['Helpers/Orca Agents.app', '.agents'],
    ['Resources/Orca Computer Use.app', '.computer-use'],
    ['Resources/Orca Menu Bar.app', '.menu-bar'],
    ['Frameworks/' + profile.name + ' Helper.app', '.helper'],
    ...['GPU', 'Plugin', 'Renderer'].map((name) => [
      'Frameworks/' + profile.name + ' Helper (' + name + ').app', '.helper.' + name
    ])
  ]) {
    const info = readBundle(join(contents, helper))
    assert(
      !identities.has(info.CFBundleIdentifier),
      'Local signatures must not compete for the same privacy grant'
    )
    assert.equal(info.CFBundleIdentifier, profile.appId + suffix)
    identities.add(info.CFBundleIdentifier)
    verifyRequirement(join(contents, helper), info.CFBundleIdentifier, signingID)
    checkPrompts(info)
  }
  for (const tool of ['keyboard-layout', 'notification-status', 'process-footprint', 'provider-exec', 'socket-owner']) {
    verifyRequirement(join(contents, 'MacOS/orca-' + tool), profile.appId + '.' + tool, signingID)
  }
  assert.deepEqual(JSON.parse(readFileSync(join(resources, 'licenses/Noven-Distribution.json'))), profile)
  assert.deepEqual(
    readFileSync(join(resources, 'licenses/Orca-MIT.txt')),
    readFileSync(join(engine, 'LICENSE'))
  )
  const studio = join(resources, 'studio')
  for (const file of [
    'dist/native-studio.mjs',
    'dist/terminal-host.mjs',
    'dist/web/index.html',
    'dist/web/studio.js',
    'dist/THIRD-PARTY-NOTICES.txt',
    'assets/spatial-canvas.html',
    'assets/spatial-illustration.css',
    'assets/spatial-body.js',
    'assets/spatial-swarm.js',
    'node_modules/node-pty/prebuilds/darwin-arm64/pty.node',
    'node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper'
  ]) {
    assert(existsSync(join(studio, file)), file)
  }
  assert(!existsSync(join(studio, 'dist/desktop.mjs')))
  assert(!existsSync(join(resources, 'app-update.yml')), 'Unexpected updater configuration')
  // Keep disabled upstream surfaces and outbound reporters out of executable desktop chunks.
  const asar = createRequire(join(engine, 'package.json'))('@electron/asar')
  const archive = join(resources, 'app.asar')
  const entries = asar.listPackage(archive)
  verifyApplicationArchive(entries)
  const scripts = entries.filter((p) => /^\/out\/(main|preload|renderer)\/.+\.js$/.test(p))
  assert(scripts.some((file) => file === '/out/preload/index.js'))
  assert(scripts.some((file) => file.startsWith('/out/main/')))
  assert(scripts.some((file) => file.startsWith('/out/renderer/')))
  for (const file of scripts) {
    assert(!/\/(?:StarNagCard|OnboardingFlow|FeatureWallModal)-/.test(file), file)
    const text = asar.extractFile(archive, file.slice(1)).toString()
    assert(
      !/agent-state-rules-engine-|agentStateRulesLiveUpdates|star-nag:|orca\.dev\/(?:whats-new\/|changelog|v1\/feedback)|(?:dev-)?app-update\.yml/.test(
        text
      ),
      file
    )
  }
  console.log('Noven package surface check:', scripts.length, 'desktop modules')
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app])
  const run = (...args) =>
    execFileSync(join(resources, 'bin/orca'), args, {
      cwd: temp,
      encoding: 'utf8',
      timeout: 20000,
      env: {
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: temp,
        TMPDIR: temp + '/',
        ORCA_CLI_COMMAND: '/usr/bin/false',
        ORCA_USER_DATA_PATH: join(temp, 'another-profile'),
        ORCA_BACKGROUND_LAUNCH: '1',
        SHELL: '/bin/zsh'
      }
    })
  assert.equal(run('--version').trim(), profile.version)
  const status = JSON.parse(run('status', '--json'))
  assert.equal(status.result.app.running, false, 'A new profile must not find an existing host.')
  assert(!existsSync(join(temp, 'another-profile')))
  assert(!existsSync(join(temp, 'Library/Application Support/orca')))
  console.log(
    'Verified signed local application, identity, helpers, license, and isolated offline launcher:',
    app
  )
} finally {
  rmSync(temp, { recursive: true, force: true })
}
