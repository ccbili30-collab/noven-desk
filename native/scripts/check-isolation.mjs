// Exercise the signed app in a private home, either empty or with unrelated owners’
// settings. Never ask macOS to unlock the user's keychain during an unattended test.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { observeNovenRun } from '../../noven/scripts/observe-run.mjs'
import { engine, profile } from './identity.mjs'
import { assertNoUpstreamRelease, exerciseFirstVisit } from './product-smoke.mjs'
import { checkStudioRestart, exercisePlainProject, exerciseStudio } from './studio-smoke.mjs'
import { saveWindow } from './record-window.mjs'
import { preparePageAgent, exercisePage } from './page-smoke.mjs'

const { _electron } = createRequire(join(engine, 'package.json'))('playwright')
const app = resolve(process.argv[2] || join(engine, 'dist/mac-arm64', profile.name + '.app'))
const sourceStudio=process.argv[2]==='--source-studio'
const sourceMode=process.argv[2]==='--source-follow'||sourceStudio
const followCase=process.argv[2]==='--source-follow'||process.argv.includes('--accept-follow')
if (sourceMode && !existsSync(resolve(engine,'../../noven/dist/native-studio.mjs'))) {
  throw new Error('缺少画布桌面模块。请先用 node native/scripts/start-source.mjs --build-only（只编译电脑端）准备窗口和画布。')
}
const pageCase = followCase ? '--follow' : ['--page', '--keep-all', '--other-page', '--long-refusal'].find((key) => process.argv.includes(key))
const libraryCase=process.argv.includes('--library')
const assistantsCase=sourceStudio && process.argv.includes('--assistants')
const firstVisit=sourceStudio && process.argv.includes('--first-use')
const shutdownCase=sourceStudio&&process.argv.includes('--drain')
const upgradeCase=sourceStudio && process.argv.includes('--upgrade')
const priorBundle=join(engine,'../release/1.4.311-noven.22',profile.name+'.app')
const continuityCase=sourceStudio && process.argv.includes('--continuity')
const draftCase=sourceStudio && process.argv.includes('--local-drafts')
const versionsCase = sourceStudio && process.argv.includes('--versions')
const cloningCase=sourceStudio && process.argv.includes('--cloning')
const pairedCase=sourceStudio && process.argv.includes('--paired')
const blank = shutdownCase || upgradeCase || draftCase || assistantsCase || firstVisit || pairedCase || cloningCase || versionsCase || continuityCase || libraryCase || !!pageCase || process.argv.includes('--blank')
const home = mkdtempSync('/private/tmp/nvl-i.')
const support = join(home, 'Library/Application Support', sourceMode && !upgradeCase ? 'Noven Source' : profile.name)
const existing = {
  '.claude/orca-agent-view.json': {
    owner: 'stablyai/orca/claude-agent-view',
    setup: 'attempted',
    binding: { context: 'Chat', chord: 'ctrl+shift+g' }
  },
  '.claude/keybindings.json': {
    bindings: [
      {
        context: 'Chat',
        bindings: { 'ctrl+shift+g': 'command:orca-agent-view', 'ctrl+g': 'command:my-own-action' }
      }
    ]
  },
  '.claude/settings.json': { env: { NATIVE_TEST_KEEP: '1' } },
  '.codex/hooks.json': { hooks: {} },
  '.codex/config.toml': '[projects."/tmp/test-fixture"]\ntrust_level = "untrusted"\n',
  '.agents/skills/orca-cli/SKILL.md': readFileSync(
    join(engine, 'skills/orca-cli/SKILL.md'),
    'utf8'
  ),
  '.agents/skills/orchestration/SKILL.md': readFileSync(
    join(engine, 'skills/orchestration/SKILL.md'),
    'utf8'
  ),
  '.orca/agent-hooks/keeper': 'ORIGINAL',
  'Library/Application Support/orca/orca-data.json': '{}'
}
const files = Object.entries(blank ? {} : existing).map(([name, value]) => [
  join(home, name),
  typeof value === 'string' ? value : JSON.stringify(value) + '\n'
])
const env = {
  ...(sourceMode && { ORCA_DEV_USER_DATA_PATH:support, ORCA_USER_DATA_PATH:support }),
  HOME: home,
  CFFIXED_USER_HOME: home,
  TMPDIR: join(home, '.tmp') + '/',
  LANG: 'zh_CN.UTF-8',
  USER: process.env.USER,
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  SHELL: '/bin/zsh',
  ...(!blank && {
    ORCA_USER_DATA_PATH: join(home, 'Library/Application Support/orca'),
    ORCA_CLI_COMMAND: '/usr/bin/false'
  }),
  ORCA_BACKGROUND_LAUNCH: '1',
  ORCA_TELEMETRY_DISABLED: '1'
}
const check = (stage) => {
  for (const [path, text] of files) assert.equal(readFileSync(path, 'utf8'), text, path)
  assert(
    !existsSync(join(home, '.agents/.orca-skill-digests')),
    'Unexpected shared skill ownership record'
  )
  if (blank && !libraryCase) {
    for (const path of ['.orca', 'Library/Application Support/orca']) {
      assert(!existsSync(join(home, path)), 'Unexpected upstream profile: ' + path)
    }
    console.log(stage, 'no upstream data or settings')
  } else {
    console.log(stage, files.length, 'files unchanged')
  }
}
const startupLog = join(home, 'first-visit.json')
async function exercise(stage,host) {
  const original = upgradeCase && stage==='fresh'
  const fromSource = sourceMode && !original
  const instance = await _electron.launch({
    executablePath: fromSource ? createRequire(join(engine,'package.json'))('electron') : join(original ? priorBundle : app, 'Contents/MacOS', profile.name),
    env,
    cwd: fromSource ? engine : home,
    timeout: 40000,
    args: [
      ...(fromSource ? [engine] : []),
      '--use-mock-keychain',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
      ...(stage === 'fresh' ? ['--log-net-log=' + startupLog] : []),
      '--lang=zh-CN',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--user-data-dir=' + support
    ]
  })
  try {
    observeNovenRun(instance)
    const page = await instance.firstWindow()
    const errors = []
    let lostOrigin=null
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if(msg.type()!=='error')return
      // Dropping the isolated child intentionally breaks its open folder event stream.
      if(lostOrigin && msg.location().url.startsWith(lostOrigin+'/api/events?') &&
        /^Failed to load resource: net::ERR_(INCOMPLETE_CHUNKED_ENCODING|CONNECTION_REFUSED)$/.test(msg.text())){
        console.log('测试画布服务已断开，目录监听中断')
        return
      }
      errors.push(msg.text().slice(0, 100))
    })
    const studio = page.frameLocator('iframe[data-noven-studio]')
    await studio.locator('.sq-create:visible, .nv-header-make:visible').first().waitFor({timeout:30000})
    if(libraryCase){
      assert.equal(await instance.evaluate(({app})=>app.getPath('userData')),support)
      if (process.argv.includes('--return-chat')) {
        await instance.evaluate(({ dialog }) => {
          dialog.showOpenDialog = async (...args) => {
            const options=args.at(-1)
            return options?.properties?.includes('openDirectory') && options.defaultPath
              ? {canceled:false,filePaths:[options.defaultPath]} : {canceled:true,filePaths:[]}
          }
        })
        const {exerciseReturn}=await import('./library-smoke.mjs')
        await exerciseReturn(page, studio, stage==='retained')
      } else await library(page,studio,stage==='retained')
      assert.deepEqual(errors,[])
      return
    }
    if(followCase || sourceStudio) {
      const identity=await instance.evaluate(({app,BrowserWindow})=>{
        const win=BrowserWindow.getAllWindows()[0]
        win.setSize(1390,864)
        return [app.getPath('userData'),win.isVisible(),win.isFocused()]
      })
      assert.deepEqual(identity,[support,false,false])
      if(followCase && stage==='retained' && process.argv.includes('--link-page')){
        const {revisitPageLink}=await import('./file-links-smoke.mjs')
        await revisitPageLink(instance,page,studio)
      }else if(shutdownCase){
        const {exerciseCloseDuringMove}=await import('./upgrade-smoke.mjs')
        await exerciseCloseDuringMove(instance,page,studio,support)
      }else if(upgradeCase) {
        const {exerciseUpgrade}=await import('./upgrade-smoke.mjs')
        await exerciseUpgrade(instance,page,studio,{home,support,stage,priorBundle,profile})
      } else if(draftCase){
        const {exerciseDrafts}=await import('./local-draft-smoke.mjs')
        await exerciseDrafts(instance,page,studio,origin=>{lostOrigin=origin})
      } else if (assistantsCase) {
        const {exerciseAssistants}=await import('./assistants-smoke.mjs')
        await exerciseAssistants(page,studio,support,stage)
      } else if (firstVisit) {
        await exerciseFirstVisit(instance,page,studio)
      } else if (pairedCase) {
        const {exercisePaired}=await import('./paired-smoke.mjs')
        await exercisePaired(instance,page,studio,host,stage)
      } else if (cloningCase) {
        const { exerciseCloning }=await import('./cloning-smoke.mjs')
        await exerciseCloning(page,studio,home,support,env)
      } else if (versionsCase) {
        const { exerciseVersions }=await import('./versions-smoke.mjs')
        await exerciseVersions(page,studio,home,support,env)
      } else if (continuityCase && process.argv.includes('--full-shelf')) {
        const {exerciseDay}=await import('./shelf-day-smoke.mjs')
        await exerciseDay({instance,page,studio,home,stage})
      } else if (continuityCase) {
        const { exerciseContinuity }=await import('./continuity-smoke.mjs')
        await exerciseContinuity(instance,page,studio,home,support,stage)
      } else if (sourceStudio) {
        await exerciseStudio(instance,page,home)
      } else {
        const { exerciseFollow }=await import('./follow-smoke.mjs')
        await exerciseFollow(instance,page,studio,home,provider)
      }
      assert.deepEqual(errors,[])
      console.log('诺文隐藏测试窗口，资料隔离，控制台无错误')
      return
    }
    if (stage === 'resume') {
      await checkStudioRestart(page)
    } else {
      await studio
        .getByRole('button', { name: '新建助手', exact: true })
        .waitFor({ timeout: 30000 })
      assert.equal(
        await page.locator('[data-noven-layout]').getAttribute('data-noven-layout'),
        'closed'
      )
      assert.equal(await page.locator('[data-noven-assistant]:visible').count(), 0)
    }
    await delay(1400)
    const identity = await instance.evaluate(({ app, BrowserWindow }) => ({
      data: app.getPath('appData'),
      user: app.getPath('userData'),
      session: app.getPath('sessionData'),
      visible: BrowserWindow.getAllWindows().some((w) => w.isVisible() || w.isFocused())
    }))
    assert.deepEqual(identity, {
      data: dirname(support),
      user: support,
      session: support,
      visible: false
    })
    const initial = await page.evaluate(async () => {
      const s = await window.api.settings.get()
      return {
        permission: s.agentPermissionDefault,
        chat: s.nativeChatPermissionMode,
        follow: s.nativeChatQueueFollowUps,
        hooks: s.agentStatusHooksEnabled,
        preTrust: s.agentWorkspaceTrustEnabled,
        parent: await window.api.repos.getDefaultCreateProjectParent(),
        repos: (await window.api.repos.list()).length,
        disabled: s.disabledTuiAgents
      }
    })
    assert.equal(initial.permission, 'ask')
    assert.equal(initial.chat, 'ask')
    assert.equal(initial.hooks, false)
    assert.equal(initial.preTrust, false)
    assert.equal(initial.follow, true)
    assert.equal(initial.repos, stage === 'resume' ? 2 : 0)
    assert.equal(initial.parent, join(home, profile.packageName, 'projects'))
    const launcher = join(app, 'Contents/Resources/bin/orca')
    const live = JSON.parse(
      execFileSync(launcher, ['status', '--json'], {
        env,
        cwd: home,
        encoding: 'utf8',
        timeout: 15000
      })
    )
    assert.equal(live.result.app.pid, instance.process().pid)
    assert.equal(live.result.runtime.appVersion, profile.version)
    assert.equal(live.result.runtime.remoteUpdateSupport.automatic, false)
    if (stage === 'page') {
      await exercisePage(instance, page, studio, home, pageCase)
      check('page')
    } else if (stage === 'fresh') {
      check('fresh startup')
      const [hosts, targets, threads] = await page.evaluate(async () => [
        (await window.api.runtimeEnvironments.list()).length,
        (await window.api.ssh.listTargets()).length,
        (await window.api.app.studioLibrary({ kind: 'index' })).threads.length
      ])
      assert.deepEqual([hosts, targets, threads], [0, 0, 0])
      await exerciseFirstVisit(instance, page, studio)
      await page.evaluate(() =>
        window.api.settings.set({ disabledTuiAgents: ['claude', 'hermes'] })
      )
      await delay(900)
      check('agent disable')
      if (blank) {
        await exercisePlainProject(page, studio, support)
        check('plain project')
      }
    } else {
      assert(initial.disabled.includes('hermes') && initial.disabled.includes('claude'))
      check(stage)
      if (stage === 'restart') {
        await exerciseStudio(instance, page, home)
        check('studio')
      }
    }
    assert.deepEqual(errors, [])
  } catch (error) {
    const dir = process.env.NOVEN_CAPTURE_DIR
    const view = instance.windows()[0]
    if (dir && view && !view.isClosed()) {
      const path=join(dir,'未通过-'+stage+'.png')
      const capture=async()=>{
        if(await view.locator('.nv-live-page webview').count())await saveWindow(instance,view,path)
        else await view.screenshot({path,scale:'css',timeout:4000})
      }
      const deadline=AbortSignal.timeout(4000)
      await Promise.race([capture(),new Promise(resolve=>deadline.addEventListener('abort',resolve,{once:true}))])
        .catch((cause)=>console.warn(cause.message))
    }
    throw error
  } finally {
    if(!shutdownCase||instance.process().exitCode===null)await instance.close()
  }
  if (stage === 'fresh') assertNoUpstreamRelease(JSON.parse(readFileSync(startupLog, 'utf8')))
}
function removeTestJobs() {
  const uid = process.getuid()
  const jobs = execFileSync('/bin/launchctl', ['list'], { encoding: 'utf8' })
  for (const line of jobs.split('\n')) {
    const name = line.trim().split(/\s+/).at(-1) || ''
    if (!name.startsWith(profile.appId + '.terminal.')) continue
    const target = 'gui/' + uid + '/' + name
    const state = execFileSync('/bin/launchctl', ['print', target], { encoding: 'utf8' })
    if (state.includes('program = ' + support + '/daemon-host/')) {
      execFileSync('/bin/launchctl', ['bootout', target])
    }
  }
}
let provider,library
try {
  mkdirSync(support, { recursive: true })
  mkdirSync(env.TMPDIR, { recursive: true })
  for (const [path, text] of files) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text, { mode: 0o600, flag: 'wx' })
  }
  if (followCase && process.argv.includes('--self-run')) {
    const local = join(home, '.local', 'bin')
    mkdirSync(local, {recursive:true})
    // Launch as Finder would. Noven must discover the user's toolchain in their own home.
    for(const tool of ['node','npm']) {
      const bin=join(dirname(process.execPath),tool)
      assert(existsSync(bin))
      symlinkSync(bin,join(local,tool))
    }
  }
  if (followCase && process.argv.includes('--local-codex')) {
    const {prepareLocalCodex}=await import('./codex-smoke.mjs')
    provider=await prepareLocalCodex(home,env)
  } else if (pageCase) preparePageAgent(home, env, pageCase)
  if(assistantsCase)preparePageAgent(home,env,'--assistants')
  if(draftCase||versionsCase||cloningCase){
    writeFileSync(join(home,'.gitconfig'),'[user]\n  name = Reader\n  email = reader@example.invalid\n[init]\n  defaultBranch = main\n')
    preparePageAgent(home,env,'--page')
  }
  if(continuityCase||pairedCase||upgradeCase)preparePageAgent(home,env,'--continuity')
  if(libraryCase) {
    const {prepareLibrary}=await import('./library-smoke.mjs')
    library=prepareLibrary(home)
    if (process.argv.includes('--return-chat')) preparePageAgent(home, env, '--page')
  }
  if(pairedCase) {
    const {withPairedStudio}=await import('./fixtures/paired-studio.mjs')
    await withPairedStudio(support,async host=>{
      await exercise('fresh',host)
      await exercise('retained',host)
    })
  } else await exercise(pageCase ? 'page' : 'fresh')
  if (firstVisit) assertNoUpstreamRelease(JSON.parse(readFileSync(startupLog, 'utf8')))
  if (upgradeCase || assistantsCase || continuityCase || libraryCase || (followCase && process.argv.includes('--link-page'))) await exercise('retained')
  if (!blank && !sourceStudio) {
    await exercise('restart')
    await exercise('resume')
  }
  check('closed')
} finally {
  provider?.close()
  removeTestJobs()
  rmSync(home, { recursive: true, force: true })
}
