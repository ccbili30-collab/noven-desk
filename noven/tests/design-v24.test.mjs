import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { runDesignScan } from '../scripts/check-design.mjs'
import { evaluateReport } from '../scripts/noven-design/check-anti-rot.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const novenRoot = path.resolve(dir, '..')

test('noven-design v0.2.0 anti-rot gate passes strictly with 0 regressions and 0 forbidden terms', () => {
  const baselinePath = path.join(novenRoot, 'scripts/noven-design/anti-rot-baseline.json')
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
  const report = runDesignScan()
  const { failures } = evaluateReport(report, baseline, { strict: true })
  assert.deepEqual(report.forbiddenTerms, [])
  assert.deepEqual(failures, [])
})

test('v24 UI architecture structural contracts hold across noven frontend & canvas assets', () => {
  const windowCss = fs.readFileSync(path.join(novenRoot, 'src/frontend/window.css'), 'utf8')
  assert.doesNotMatch(windowCss, /\.nv-wordmark\s*\{[^}]*left:\s*50%/s)
  assert.match(windowCss, /\.nv-wordmark\s*\{[^}]*width:\s*44px;\s*height:\s*44px;/s)

  const workModesCss = fs.readFileSync(path.join(novenRoot, 'src/frontend/assistant/work-modes.css'), 'utf8')
  assert.match(workModesCss, /\[data-missing=true\]\s+\.nv-slot-menu\s*\{\s*margin-inline-start:\s*0;/)

  const deskToolbar = fs.readFileSync(path.join(novenRoot, 'src/frontend/canvas/DeskToolbar.tsx'), 'utf8')
  assert.equal(deskToolbar.includes('showTree'), false)

  const spatialHtml = fs.readFileSync(path.join(novenRoot, 'assets/spatial-canvas.html'), 'utf8')
  assert.equal(spatialHtml.includes("actionButton(document,'back')"), false)

  const workPresence = fs.readFileSync(path.join(novenRoot, 'src/frontend/assistant/work-presence.ts'), 'utf8')
  assert.equal(workPresence.includes("show(anchor, 'chat', speech, activity)"), false)

  const nativePointer = fs.readFileSync(path.join(novenRoot, 'src/frontend/assistant/native-pointer.ts'), 'utf8')
  assert.equal(nativePointer.includes('takeCanvas()'), false)
})
