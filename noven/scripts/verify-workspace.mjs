/**
 * [设计意图] 一次只打开一个验收窗口。只运行使用独立资料的已知路线，
 * 不从目录里搜集脚本，避免真实对话、已安装的应用或手动工具被意外调用。
 * 浏览器由每个用例在 finally 中关闭。遇到其他任务的浏览器只报告，不代为关闭。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const suites = [
  'physical-web', 'design-web', 'creation-motion-web', 'creation-web', 'layout-document-web', 'hall-web', 'library-web',
  'reading-web', 'document-undo-web', 'document-width-web', 'document-recovery-web', 'live-media-web', 'palette-web', 'trash-recovery-web',
  'desk-routes-web', 'folder-target-web', 'folder-web', 'folder-desk-web', 'project-desk-web',
  'conversation-local', 'conversation-placement-web', 'conversation-model-web', 'chat-desk-web', 'conversation-web',
  'original-readback-web', 'original-projects-web', 'original-reconnect-web', 'engineering-web',
  'live-desk-web', 'studio-arrange-web', 'studio-arrange-web --page', 'studio-arrange-web --paged', 'studio-arrange-web --theme', 'studio-arrange-web --intent', 'studio-arrange-web --paper', 'studio-arrange-web --cover', 'studio-arrange-web --handoff', 'studio-arrange-web --flight', 'tree-web', 'reference-web', 'showroom-web', 'desktop', 'self-hosting-web',
]
const env = { ...process.env }
for (const name of ['SHOWROOM_URL', 'SHOTS', 'START_IMAGE', 'HALL_IMAGE', 'NOVEN_READ_CHAT', 'NOVEN_EXPECT_FOLDER']) {
  delete env[name]
}
if (env.NOVEN_EVIDENCE) {
  env.SHOTS = env.NOVEN_EVIDENCE = resolve(env.NOVEN_EVIDENCE)
  mkdirSync(env.NOVEN_EVIDENCE, { recursive: true })
}

function checkBrowser() {
  const windows = process.platform === 'win32'
  const list = windows
    ? execFileSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8' })
    : execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8' })
  if (list.split(/\r?\n/).some(row => /(?:^|["/])(?:chrome-headless-shell|headless_shell)(?:\.exe)?(?:"|$)/i.test(row.trim()))) {
    throw new Error('还有无头浏览器在运行。请等它退出后再验收。')
  }
}

checkBrowser()
const failures = []
for (const [index, suite] of suites.entries()) {
  console.log(`\n[${index+1}/${suites.length}] ${suite}`)
  const [file, ...args] = suite.split(' ')
  const result = spawnSync(process.execPath, [`tests/${file}.mjs`, ...args], { cwd: root, env, stdio: 'inherit' })
  checkBrowser()
  if (result.error) throw result.error
  if (result.signal) throw new Error(`${suite} · 验收中断`)
  if (result.status !== 0) failures.push(suite)
}
if (failures.length) throw new Error(`未通过 · ${failures.join('、')}`)
console.log(`界面实操全部通过 · ${suites.length} 组`)
