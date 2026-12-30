/** Check a standalone copy, even when the surrounding monorepo is absent. */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { motionCSS } from '../src/controls/motion/timing.ts'

const source = (path) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')
const files = (dir) =>
  readdirSync(join(import.meta.dirname, '..', dir), { recursive: true })
    .filter((name) => /\.(?:tsx?|css)$/.test(name))
    .map((name) => dir + '/' + name.replaceAll('\\', '/'))

test('engineering controls and canvas files consume the studio palette, motion and copy', () => {
  const view = files('src/frontend/engineering')
  const css = [
    motionCSS,
    source('assets/spatial-surface.css'),
    source('assets/spatial-illustration.css'),
    source('assets/spatial-attention.css'),
    source('src/frontend/styles/tokens.ts'),
    source('src/frontend/styles/actions.ts'),
    source('assets/spatial-canvas.html'),
    ...view.filter((path) => path.endsWith('.css')).map(source),
  ].join('\n')
  const tokens = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))
  for (const path of [...view, 'assets/spatial-body.js', 'assets/spatial-project.css', 'assets/spatial-illustration.css']) {
    const content = source(path).replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(content, /#[a-f\d]{3,8}\b|cubic-bezier\s*\(|\bsetInterval\s*\(|dangerouslySetInnerHTML/i, path)
    if (!path.endsWith('locales.ts')) assert.doesNotMatch(content, /[\p{Script=Han}]/u, path)
    for (const [, name] of content.matchAll(/var\((--[\w-]+)[,)]/g)) assert.ok(tokens.has(name), path + ' uses ' + name)
  }
})

test('the spatial shell keeps its single board, native drag safeguards and event-driven updates', () => {
  const shell = source('assets/spatial-canvas.html')
  assert.ok(shell.trimEnd().split('\n').length <= 1600)
  assert.match(source('assets/spatial-surface.css'), /\.trash-btn\b/)
  assert.match(shell,/api\/noven-assets\?name=spatial-surface\.css/)
  assert.match(shell, /\bcurActive\b/)
  assert.match(source('assets/spatial-widgets.js'), /-webkit-user-drag:\s*none/)
  assert.match(source('assets/spatial-attention.css'), /clip-path:\s*inset/)
  for (const name of ['canvas.html', 'body.js', 'widgets.js', 'attention.js']) {
    assert.doesNotMatch(source('assets/spatial-' + name), /\bsetInterval\s*\(|\.observe\(\s*document\.body\b/)
  }
})

test('the native runner and its ports stay independent of the user interface and assistant', () => {
  const ports = files('src/backend/engineering/orca')
  assert.ok(ports.length > 0)
  assert.match(source('licenses/Orca.txt'), /MIT License/)
  for (const path of ports) {
    assert.match(source(path), /stablyai\/orca [\da-f]{8,40}[\s\S]*licenses\/Orca\.txt/, path)
  }
  for (const path of files('src/backend/engineering')) {
    assert.doesNotMatch(source(path), /from ['"][^'"]*(?:intelligence|\/frontend\/)/, path)
  }
  for (const path of [...files('src/frontend/engineering'), 'src/protocol/engineering.ts']) {
    assert.doesNotMatch(source(path), /from ['"](?:node:|node-pty|(?:\.\.\/)+backend\/)/, path)
  }
})

test('conversation panels and shared reading controls use the studio palette and localized copy', () => {
  const view = [...files('src/frontend/assistant'), ...files('src/controls/markdown'), 'src/controls/CopyButton.tsx']
  const tokens = new Set([...['src/frontend/styles/tokens.ts', 'src/frontend/styles/actions.ts', 'src/frontend/window.css', ...view.filter(p => p.endsWith('.css'))]
    .map(source).concat(motionCSS).join('\n').matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]))
  for (const path of view) {
    const content = source(path).replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(content, /#[a-f\d]{3,8}\b|cubic-bezier\s*\(|\bsetInterval\s*\(|dangerouslySetInnerHTML/i, path)
    if (!/\/(words|locales)\.ts$/.test(path)) assert.doesNotMatch(content, /[\p{Script=Han}]/u, path)
    for (const [, name] of content.matchAll(/var\((--[\w-]+)[,)]/g)) assert.ok(tokens.has(name), path + ' uses ' + name)
  }
})

test('the assistant renderer keeps its source notices in the distribution', () => {
  const ports = [...files('src/controls/search'), ...files('src/controls/markdown/orca'), ...files('src/frontend/assistant/orca'), 'src/frontend/assistant/autoscroll.ts']
  for (const path of ports) assert.match(source(path), /Orca v[\d.]+ .*licenses\/Orca\.txt/, path)
  const notices = source('dist/THIRD-PARTY-NOTICES.txt')
  for (const name of ['react-markdown', 'remark-gfm', 'remark-cjk-friendly', 'lowlight', 'highlight.js']) {
    assert.ok(notices.includes(name + '@'), 'No notice for ' + name)
  }
})
