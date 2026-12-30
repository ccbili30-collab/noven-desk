/** Source discovery and assistant edits share one project boundary. Never run a shell to interpret a query. */
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { checkedDirectory, entryInfo, projectParts } from 'noven-ledger'
import { classifyWorkspaceFile, launchFile } from 'noven-ledger/workspace-board'
import type { Checkout } from 'noven-protocol'
import { ignored } from './base-files.ts'
import { EngineeringError, git } from './native.ts'
import { ellipsizeCodeUnits, searchMatchLineParts } from './orca/search-context.ts'
import { fingerprint } from './source.ts'
import { slot, stale } from './source-mutations.ts'

const excluded = /^(?:node_modules|vendor|dist|coverage|target|out|build|__pycache__|venv)$/i
const secret =
  /(?:^|[._-])(?:env|credentials?|secrets?|id_rsa|id_ed25519|private[-_]key|(?:auth|access)[-_]token)(?:[._-]|$)/i
async function repository(tree: Checkout) {
  return !!tree.head || !!(await entryInfo(join(tree.path, '.git')))
}

function supported(path: string, folder = false) {
  try {
    const parts = projectParts(path)
    if (parts.some((part) => excluded.test(part) || secret.test(part))) return false
    return folder || !!launchFile(path) || ['code', 'markdown', 'html'].includes(classifyWorkspaceFile(path))
  } catch {
    return false
  }
}

export async function allowedPath(tree: Checkout, path: unknown): Promise<string> {
  if (typeof path !== 'string' || !supported(path) || ((await repository(tree)) && (await ignored(tree.path, path))))
    throw new EngineeringError('invalid')
  return path
}

function integer(value: unknown, max: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max)
    throw new EngineeringError('invalid')
  return value
}

async function directory(tree: Checkout, path: unknown) {
  if (path === undefined || path === '') return ''
  if (typeof path !== 'string') throw new EngineeringError('invalid')
  const name = path.endsWith('/') ? path.slice(0, -1) : path
  if (!supported(name, true)) throw new EngineeringError('invalid')
  let dir = tree.path
  for (const part of projectParts(name)) {
    dir = await checkedDirectory(dir, [part])
    if (await entryInfo(join(dir, '.git'))) stale()
  }
  return name + '/'
}

async function sourceNames(tree: Checkout, prefix: string, recursive: boolean) {
  if (await repository(tree)) {
    const output = await git(tree.path, [
      '--literal-pathspecs',
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      prefix || '.',
    ])
    return [...new Set(output.split('\0').filter((name) => name.startsWith(prefix) && supported(name)))].sort()
  }
  const names: string[] = []
  const folders = [prefix]
  let visited = 0
  for (const folder of folders) {
    const dir = await checkedDirectory(tree.path, folder ? projectParts(folder.slice(0, -1)) : [])
    if (folder && (await entryInfo(join(dir, '.git')))) continue
    for (const item of await readdir(dir, { withFileTypes: true })) {
      if (++visited > 30_000) throw new EngineeringError('large')
      const path = folder + item.name
      if (item.isFile() && supported(path)) names.push(path)
      else if (item.isDirectory() && supported(path, true)) {
        if (recursive) folders.push(path + '/')
        else names.push(path + '/')
      }
    }
  }
  return names.sort()
}

function position(input: Record<string, unknown>, scope: string) {
  if (input.cursor === undefined) return [0, 0] as const
  const parts = typeof input.cursor === 'string' && /^([a-f0-9]{24}):(\d{1,7}):(\d{1,7})$/.exec(input.cursor)
  if (!parts || parts[1] !== scope) stale()
  return [Number(parts[2]), Number(parts[3])] as const
}

/** A continuation is bound to the actual checkout, search and ordered source names. Re-check every path on each page. */
export async function findSources(tree: Checkout, input: Record<string, unknown>, check: () => void) {
  const prefix = await directory(tree, input.path)
  const search = input.action === 'search'
  const limit = integer(input.limit ?? (search ? 30 : 200), search ? 80 : 400)
  const query = input.query
  if (search && (typeof query !== 'string' || !query.trim() || query.length > 200 || /[\r\n\0]/.test(query)))
    throw new EngineeringError('invalid')
  const names = await sourceNames(tree, prefix, search)
  const scope = fingerprint([tree.id, tree.head, input.action, query, prefix, names]).slice(0, 24)
  const [start, line] = position(input, scope)
  if (!search) {
    const rows = [...new Set(names.map((path) => path.slice(0, path.indexOf('/', prefix.length) + 1 || path.length)))]
    const files: string[] = []
    for (let i = start; i < rows.length; i++) {
      check()
      if (files.length === limit) return { files, limited: true, next: scope + ':' + i + ':0' }
      const path = rows[i]!
      try {
        if (path.endsWith('/')) await directory(tree, path.slice(0, -1))
        else if (!(await slot(tree.path, path)).file) continue
        files.push(path)
      } catch {
        /* unreadable or replaced */
      }
    }
    return { files, limited: false }
  }
  const matches: { path: string; line: number; column: number; excerpt: string }[] = []
  const page = (file: number, row: number) => ({
    matches,
    limited: true,
    next: scope + ':' + file + ':' + row,
    skipped,
  })
  let bytes = 0,
    skipped = 0
  for (let i = start; i < names.length; i++) {
    check()
    if (i - start >= 1000 || bytes > 8 * 1024 * 1024) return page(i, 0)
    const path = names[i]!
    const source = await slot(tree.path, path).catch(() => undefined)
    if (!source?.file) {
      skipped++
      continue
    }
    const content = source.file.content
    bytes += Buffer.byteLength(content)
    const lines = content.split(/\r?\n/)
    for (let row = i === start ? line : 0; row < lines.length; row++) {
      const lineContent = lines[row]!
      const column = lineContent.indexOf(query as string) + 1
      if (!column) continue
      if (matches.length === limit) return page(i, row)
      const { before, match, after } = searchMatchLineParts({
        lineContent,
        column,
        matchLength: (query as string).length,
      })
      matches.push({ path, line: row + 1, column, excerpt: before + match + ellipsizeCodeUnits(after, 110) })
    }
  }
  return { matches, limited: false, skipped }
}

export async function readSource(tree: Checkout, path: unknown) {
  const place = await slot(tree.path, await allowedPath(tree, path))
  const source = place.file ?? stale()
  const version = fingerprint([tree.id, tree.head, source.path, source.fileId, source.mode, source.content])
  return { source, version, place }
}

export async function readLines(tree: Checkout, input: Record<string, unknown>) {
  const {
    source: { path, content },
    version,
  } = await readSource(tree, input.path)
  const lines = content.split('\n')
  if (input.line === undefined && input.count === undefined && Buffer.byteLength(content) <= 128 * 1024)
    return { path, content, version, line: 1, total: lines.length, limited: false }
  const start = integer(input.line ?? 1, lines.length) - 1
  const count = integer(input.count ?? 200, 1000)
  let end = Math.min(start + count, lines.length)
  let text = lines.slice(start, end).join('\n')
  while (end > start + 1 && Buffer.byteLength(text) > 128 * 1024) {
    end = start + Math.floor((end - start) / 2)
    text = lines.slice(start, end).join('\n')
  }
  if (Buffer.byteLength(text) > 128 * 1024) throw new EngineeringError('large')
  return {
    path,
    content: text,
    version,
    line: start + 1,
    total: lines.length,
    limited: start > 0 || end < lines.length,
    ...(end < lines.length && { nextLine: end + 1 }),
  }
}
