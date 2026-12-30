#!/usr/bin/env node
/**
 * Noven Design v0.2.0 静态反腐化门禁（离线固化版）
 * 覆盖：noven/src、noven/assets、native/engine/src/renderer/src/studio
 *
 * 用法：
 *   node noven/scripts/check-design.mjs                  # 按基线执行 --strict 门禁检查
 *   node noven/scripts/check-design.mjs --write-baseline # 写入或收紧历史基线
 *   node noven/scripts/check-design.mjs --json           # 输出 JSON 报告
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateReport, scanProject } from './noven-design/check-anti-rot.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const novenRoot = path.resolve(scriptDir, '..')
const repoRoot = path.resolve(novenRoot, '..')
const baselinePath = path.join(scriptDir, 'noven-design', 'anti-rot-baseline.json')

const TARGETS = [
  {
    prefix: 'noven/src',
    root: path.join(novenRoot, 'src'),
    allow: ['controls/styles', 'controls/motion', 'frontend/styles', 'frontend/motion'],
    skip: ['__tests__']
  },
  {
    prefix: 'noven/assets',
    root: path.join(novenRoot, 'assets'),
    allow: ['spatial-surface.css'],
    skip: []
  },
  {
    prefix: 'native/engine/src/renderer/src/studio',
    root: path.join(repoRoot, 'native/engine/src/renderer/src/studio'),
    allow: ['studio-theme.ts'],
    skip: []
  }
]

const FORBID_TERMS = ['欧卡']

function prefixMap(map, prefix) {
  const out = {}
  for (const [key, value] of Object.entries(map || {})) {
    out[`${prefix}/${key}`] = value
  }
  return out
}

export function runDesignScan() {
  const merged = {
    colors: {},
    curves: {},
    intervals: {},
    retiredUsages: [],
    floatingIslands: {},
    nestedBorders: {},
    fakeMorphs: {},
    forbiddenTerms: []
  }

  for (const target of TARGETS) {
    if (!fs.existsSync(target.root)) continue
    const part = scanProject({
      root: target.root,
      allow: target.allow,
      skip: target.skip,
      forbidTerms: FORBID_TERMS
    })
    Object.assign(merged.colors, prefixMap(part.colors, target.prefix))
    Object.assign(merged.curves, prefixMap(part.curves, target.prefix))
    Object.assign(merged.intervals, prefixMap(part.intervals, target.prefix))
    Object.assign(merged.floatingIslands, prefixMap(part.floatingIslands, target.prefix))
    Object.assign(merged.nestedBorders, prefixMap(part.nestedBorders, target.prefix))
    Object.assign(merged.fakeMorphs, prefixMap(part.fakeMorphs, target.prefix))
    for (const item of part.retiredUsages) {
      merged.retiredUsages.push({
        ...item,
        definedIn: `${target.prefix}/${item.definedIn}`,
        usedIn: `${target.prefix}/${item.usedIn}`
      })
    }
    for (const hit of part.forbiddenTerms) {
      merged.forbiddenTerms.push({
        ...hit,
        file: `${target.prefix}/${hit.file}`
      })
    }
  }

  return merged
}

function main() {
  const args = new Set(process.argv.slice(2))
  const writeBaseline = args.has('--write-baseline')
  const jsonOutput = args.has('--json')
  const report = runDesignScan()

  if (writeBaseline) {
    const baseline = {
      source: 'ccbili30-collab/noven-design@0.2.0',
      colors: report.colors,
      curves: report.curves,
      intervals: report.intervals,
      floatingIslands: report.floatingIslands,
      nestedBorders: report.nestedBorders,
      fakeMorphs: report.fakeMorphs
    }
    fs.writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + '\n', 'utf8')
    console.log(`已写入 noven-design 反腐化基线: ${path.relative(repoRoot, baselinePath)}`)
    if (report.forbiddenTerms.length > 0) {
      console.error('发现禁止词汇违规（基线不豁免）：')
      for (const hit of report.forbiddenTerms) {
        console.error(`  - ${hit.file}: "${hit.term}" × ${hit.count}`)
      }
      process.exit(1)
    }
    return
  }

  const baseline = fs.existsSync(baselinePath)
    ? JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
    : {}
  const result = evaluateReport(report, baseline, { strict: true })
  const ok = result.failures.length === 0

  if (jsonOutput) {
    console.log(JSON.stringify({ ok, ...result, report }, null, 2))
  } else if (ok) {
    console.log(
      `[noven-design v0.2.0] 反腐化门禁通过（0 新增违规，0 禁用词违规；扫描 ${TARGETS.map((t) => t.prefix).join(', ')}）`
    )
  } else {
    console.error('[noven-design v0.2.0] 反腐化门禁未通过：')
    for (const msg of result.failures) {
      console.error(`  ✗ ${msg}`)
    }
    for (const msg of result.warnings) {
      console.warn(`  ! ${msg}`)
    }
  }

  if (!ok) process.exit(1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
