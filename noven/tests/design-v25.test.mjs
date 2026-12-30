import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { TOKENS_CSS } from '../src/frontend/styles/tokens.ts'
import { workLightCSS } from '../src/frontend/styles/work-light.ts'
import { destinations } from '../src/frontend/assistant/work-targets.ts'
import { clampViewfinderBox, resolveCaptureViewfinder } from '../src/frontend/canvas/capture-viewfinder.ts'
import { sourceModule } from './source-module.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const novenRoot = path.resolve(dir, '..')

test('tokens.ts splits light/dark data-noven-soften without hardcoded #71889d and promotes accent ink tokens', () => {
  assert.equal(TOKENS_CSS.includes('#71889d'), false)
  assert.match(TOKENS_CSS, /html\[data-noven-soften\]\s+body:not\(\[data-ds-dark-theme\]\)/)
  assert.match(TOKENS_CSS, /html\[data-noven-soften\]\s+body\[data-ds-dark-theme\]/)
  assert.match(TOKENS_CSS, /:root\s*\{[^}]*--nv-on-accent:\s*#fff;[^}]*--nv-create-fill:\s*var\(--nv-accent\);[^}]*--nv-create-ink:\s*var\(--nv-on-accent\);[^}]*--nv-folder-ink:\s*var\(--nv-accent\);/)
  assert.match(TOKENS_CSS, /body\[data-ds-dark-theme\]\s*\{[^}]*--nv-on-accent:\s*#fff;[^}]*--nv-create-fill:\s*var\(--nv-accent\);[^}]*--nv-create-ink:\s*var\(--nv-on-accent\);[^}]*--nv-folder-ink:\s*var\(--nv-accent\);/)
})

test('WorkModes toggles CreateProjectAction and section plus buttons cleanly, and window.css anchors bird at 0px drift', () => {
  const workModes = fs.readFileSync(path.join(novenRoot, 'src/frontend/assistant/WorkModes.tsx'), 'utf8')
  assert.match(workModes, /onClick=\{\(\)=>e\.change\(step \? undefined : 'choose'\)\}/)
  assert.match(workModes, /aria-expanded=\{opened\}/)

  const windowCss = fs.readFileSync(path.join(novenRoot, 'src/frontend/window.css'), 'utf8')
  assert.match(windowCss, /\.nv-handle\s*\{[^}]*margin-inline:\s*-4px;\s*padding:\s*0;/)
  assert.match(windowCss, /\.nv-assistant-slot\s*\{[^}]*margin-inline:\s*-4px;\s*padding:\s*0;/)
})

test('DeskToolbar keeps addDesk unobstructed in expanded theme rooms', () => {
  const toolbar = fs.readFileSync(path.join(novenRoot, 'src/frontend/canvas/DeskToolbar.tsx'), 'utf8')
  assert.match(toolbar, /\{!project&&expanded\?<ActionButton disabled=\{disabled\} action="addDesk"/)
  assert.match(toolbar, /if\(!p\.expanded\)items\.push\(actionItem\('addDesk'\)\)/)
})

test('ViewImage work targets carry image media flag and workLightCSS renders mint scan band', () => {
  const file = { fileId: 'img-1', mtime: 42 }
  const rows = new Map([['shots/preview.png', file]])
  const work = {
    working: true,
    edits: [],
    step: {
      id: 's1',
      action: 'read',
      media: 'image',
      paths: ['shots/preview.png'],
      originals: [{ path: 'shots/preview.png', file }],
      failed: false
    }
  }
  const map = destinations(work, rows)
  assert.equal(map.get('shots/preview.png')?.media, 'image')
  assert.equal(map.get('shots/preview.png')?.light, 'read')
  assert.match(workLightCSS, /\.sticker\[data-work-media="image"\]:is\(\[data-work="read"\],\[data-work="seen"\],\[data-work-spot="eye"\]\)::before/)
  assert.match(workLightCSS, /@keyframes nv-image-scan/)
})

test('canvas capture viewfinder resolves explicit region, sticker target, and stage fallback cleanly', () => {
  const viewport = { width: 1200, height: 800 }
  const stage = { left: 0, top: 0, width: 1200, height: 800 }

  const explicit = resolveCaptureViewfinder({
    region: { x: 100, y: 120, width: 320, height: 240 },
    stage,
    viewport
  })
  assert.deepEqual(explicit, {
    box: { left: 100, top: 120, width: 320, height: 240 },
    label: '320 × 240'
  })

  const sticker = resolveCaptureViewfinder({
    sticker: { rect: { left: 40, top: 60, width: 260, height: 180 }, title: '登录截图', path: 'shots/login.png' },
    stage,
    viewport
  })
  assert.deepEqual(sticker, {
    box: { left: 40, top: 60, width: 260, height: 180 },
    label: '登录截图'
  })

  const fallback = resolveCaptureViewfinder({ stage, activeCap: '首页工作台', viewport })
  assert.deepEqual(fallback, {
    box: { left: 8, top: 8, width: 1184, height: 784 },
    label: '首页工作台'
  })

  assert.deepEqual(clampViewfinderBox({ left: -20, top: -10, width: 10, height: 10 }, viewport), {
    left: 2,
    top: 2,
    width: 24,
    height: 24
  })
})

test('spatial capture channel validates and forwards capture region without stealing focus', async (t) => {
  const { createCaptureChannel } = await sourceModule(t, 'spatial-capture.ts')
  const attentionJs = fs.readFileSync(path.join(novenRoot, 'assets/spatial-attention.js'), 'utf8')
  assert.match(attentionJs, /data-noven-capture-frame/)
  assert.match(attentionJs, /data-nd-overlay/)
  assert.match(attentionJs, /aria-hidden/)
  assert.equal(attentionJs.includes('frame.focus('), false)

  const projectCss = fs.readFileSync(path.join(novenRoot, 'assets/spatial-project.css'), 'utf8')
  assert.match(projectCss, /\.nv-capture-viewfinder\[data-nd-overlay\]/)
  assert.match(projectCss, /pointer-events:\s*none;/)

  const channel = createCaptureChannel()
  const sent = []
  const source = {
    root: '/tmp/noven-cap-test',
    sessionId: 'sess-1',
    refs: [{ kind: 'selection', root: '/tmp/noven-cap-test', viewId: 'v-1' }],
    canWrite: () => false
  }
  await assert.rejects(
    channel.request(source, { region: { x: 0, y: 0, width: -10, height: 50 } }, () => true, (ev) => sent.push(ev)),
    /Invalid capture region/
  )
  assert.equal(sent.length, 0)
})
