/**
 * [设计意图] 同一份工程入口供桌面贴纸、工程面板和助手使用。只读配置，展示时绝不运行。
 * 路径按真实目录逐层检查。执行时重新解析，绑定原件、命令和已展示的版本。
 * 包管理器和参数引用沿用 Orca。配置声明有歧义时不猜，不把脚本内容拼入系统命令。
 */
import { readdir, realpath } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { entryInfo } from 'noven-ledger'
import type { Checkout, Recipe } from 'noven-protocol'
import { asRecord, parseJsonObject, inspectPackageManagerSetupCandidate } from './orca/package-manager.ts'
import { launchFile } from 'noven-ledger/workspace-board'
import { nativeTasks, quote, type Definition } from './file-recipes.ts'
import { EngineeringError } from './native.ts'
import { fingerprint, sourceFile, type SourceFile } from './source.ts'

function bind(source: SourceFile, definitions: Definition[], revision = ''): Recipe[] {
  const { path, fileId } = source
  const prefix = path.slice(0, -source.name.length)
  const content = fingerprint([path, fileId, source.content, revision])
  const cwd = prefix && 'cd ' + quote('./' + prefix) + ' && '
  return definitions.map((item) => {
    // The same file can be reached from nested project registrations. Its approval stamp stays project-specific.
    const key = fingerprint([source.file, item.command]).slice(0, 24)
    return { ...item, path, fileId, key, command: cwd + item.command, stamp: fingerprint([content, item.command]) }
  })
}

const scriptKind: Record<string, Recipe['id']> = {
  dev: 'run',
  start: 'run',
  serve: 'run',
  preview: 'run',
  test: 'test',
  build: 'build',
  check: 'check',
  lint: 'check',
}
const order = Object.keys(scriptKind)
async function packageTasks(source: SourceFile) {
  const scripts = asRecord(parseJsonObject(source.content)?.scripts)
  if (!scripts) return []
  const suggestion = await inspectPackageManagerSetupCandidate(
    async () => source.content,
    async (name) => !!(await entryInfo(join(source.dir, name)))?.isFile(),
  )
  if (!suggestion) return []
  const manager = suggestion.setup.split(' ')[0]!
  const rows: Definition[] = []
  const names = Object.keys(scripts).filter((k) => /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,72}$/.test(k))
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  names.sort((a, b) => rank(a) - rank(b))
  for (const name of names.slice(0, 48)) {
    const body = scripts[name]
    if (typeof body !== 'string' || !body.trim() || body.length > 2048) continue
    const id = Object.hasOwn(scriptKind, name) ? scriptKind[name]! : 'run'
    rows.push({ id, label: name, detail: body, command: manager + ' run ' + name })
  }
  rows.push({ id: 'install', command: suggestion.setup })
  return bind(source, rows, suggestion.files.join('/'))
}

async function fileRecipes(root: string, path: string): Promise<Recipe[]> {
  if (!launchFile(path)) return []
  const source = await sourceFile(root, path)
  if (!source) return []
  if (source.name === 'package.json') return packageTasks(source)
  return bind(source, nativeTasks(source))
}

async function noven(root: string, prefix: string) {
  const source = await sourceFile(root, prefix + 'package.json')
  if (!source) return
  const data = parseJsonObject(source.content)
  if (data?.name !== 'noven' || data.productName !== 'Noven') return
  const launcher = await sourceFile(root, prefix + 'scripts/launch.mjs')
  if (!launcher) return
  const base = 'node ' + launcher.path + ' '
  // 只有完整工程含桌面入口。单独打开画布目录时，绝不向上查找或执行项目外的脚本。
  const suite = prefix
    ? await sourceFile(root, 'native/scripts/test-workspace.mjs').catch(() => undefined)
    : undefined
  const manifest = { ...source, name: source.path }
  const revision = fingerprint([launcher.fileId, launcher.content])
  const recipes = bind(
    manifest,
    [
      { id: 'preview', command: base + 'dev:web --port 0 --no-open' },
      { id: 'build', command: base + 'build' },
    ],
    revision,
  )
  recipes.push(...bind(
    manifest,
    [{ id: 'test', command: suite ? 'node ' + suite.path : base + 'test' }],
    suite ? fingerprint([revision, suite.fileId, suite.content]) : revision,
  ))
  const buildRoot = await realpath(source.dir)
  return { recipes, buildRoot, serving: buildRoot === dirname(import.meta.dirname) }
}

async function studioCommands(root: string) {
  for (const prefix of ['noven/', '']) {
    const studio = await noven(root, prefix).catch(() => undefined)
    if (studio) return studio
  }
}

export async function recipes(root: string): Promise<Pick<Checkout, 'recipes' | 'buildRoot' | 'serving'>> {
  const studio = await studioCommands(root)
  if (studio) return studio
  const files = await readdir(root, { withFileTypes: true })
  const names = files.filter((row) => row.isFile() && launchFile(row.name)).map((row) => row.name)
  names.sort(
    (a, b) => Number(launchFile(b) === 'manifest') - Number(launchFile(a) === 'manifest') || a.localeCompare(b),
  )
  const items = await commands({ path: root, recipes: [] }, names.slice(0, 32))
  return items.length ? { recipes: items } : {}
}

export async function commands(tree: Pick<Checkout, 'recipes' | 'path'>, paths?: unknown): Promise<Recipe[]> {
  if (paths === undefined) return tree.recipes ?? []
  if (!Array.isArray(paths) || paths.length > 64 || paths.some((p) => typeof p !== 'string' || p.length > 1024)) {
    throw new EngineeringError('invalid', 400)
  }
  const names = new Set<string>(paths)
  const catalog =
    tree.recipes ??
    (names.has('package.json') || names.has('noven/package.json')
      ? (await studioCommands(tree.path))?.recipes
      : undefined)
  const groups = await Promise.all(
    [...names].map((path) => {
      const known = catalog?.filter((r) => r.path === path)
      return known?.length ? known : fileRecipes(tree.path, path).catch(() => [])
    }),
  )
  return groups.flat()
}

export async function reviewed(tree: Checkout, request: Record<string, unknown>): Promise<Recipe> {
  const task = (await commands(tree, [request.path])).find((r) => r.key === request.key && r.stamp === request.stamp)
  if (!task) throw new EngineeringError('changed')
  if (tree.serving) throw new EngineeringError('serving')
  return task
}
