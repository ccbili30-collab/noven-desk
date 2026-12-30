/** The ordinary files behind the tree, workspace tools and folder contents. */
import type { BigIntStats } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { readDirMeta } from './directory-meta.ts'
import { isCardDocument, type InventoryIssue, type WorkspaceEntry } from './workspace-model.ts'
import { withProjectLock } from './project-mutations.ts'
import { inventoryIdentities } from './document-identity.ts'
import { type FileIdentityScope, checkedDirectory, invalidEntry, projectParts, projectSegment, fileIdentityScope, physicalFileId, projectEntry, PROJECT_EXCLUSIONS } from './project-files.ts'

/** A physical entry with optional preview and visibility information. */
export interface InventoryRow extends WorkspaceEntry {
  readonly mtime: number
  readonly bytes: number
  readonly dir?: true
  readonly hidden?: true
}

const isIgnoredFile = (name: string): boolean => /\.(pyc|pyo)$/iu.test(name)
const hasPreview = (name: string): boolean => /\.(md|markdown|mdx|txt|html?)$/iu.test(name)

/** 同一文件头读取正文摘要或卡片声明。网页内容不进入文本摘要。 */
type Preview = Pick<WorkspaceEntry, 'excerpt' | 'card'>
type ReadExcerpt = (root: string, full: string, expected: string, info: BigIntStats, scope: FileIdentityScope) => Promise<Preview | undefined>
const stamp = (id: string, info: BigIntStats) => `${id}.${info.size}.${info.mtimeNs}.${info.ctimeNs}`

const readFileExcerpt: ReadExcerpt = async (root, full, expected, info, scope) => {
  if (!hasPreview(full)) return
  let handle
  try {
    handle = await open(full, 'r')
    const actual = await handle.stat({ bigint: true })
    if (!actual.isFile() || stamp(await physicalFileId(root, full, actual, scope), actual) !== stamp(expected, info)) return
    const buf = Buffer.alloc(512)
    const { bytesRead } = await handle.read(buf, 0, 512, 0)
    const header = buf.subarray(0, bytesRead).toString('utf8')
    if (/\.html?$/iu.test(full)) return isCardDocument(header) ? { card: true } : {}
    const text = header
      .replace(/^---[\s\S]*?---\s*/, '')
      .split(/\r?\n/)
      .map(line => line.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)/, '').trim())
      .filter(Boolean)
      .map(line => line.replace(/\s+/g, ' '))
      .join('\n')
      .trim()
    return { excerpt: text.length > 140 ? `${text.slice(0, 140)}…` : text }
  } catch {
    return undefined
  } finally {
    await handle?.close().catch(() => undefined)
  }
}


interface InventoryOptions {
  readonly depth?: number
  /** Load the hall and only those folders leading to this selection. */
  readonly near?: string
  readonly readPreview?: ReadExcerpt
  readonly identities?: boolean
}

interface VisibleFolder {
  readonly parts: string[]
  readonly meta: Awaited<ReturnType<typeof readDirMeta>>
}

async function inventory(
  root: string, canonical: string, options: InventoryOptions, mode: 'display' | 'tree' | 'transfer', start?: VisibleFolder,
) {
  const issues: InventoryIssue[] = []
  let partial = false
  const listingOnly = mode === 'display'
  function denied(error: unknown, parts: readonly string[]): boolean {
    const code = (error as NodeJS.ErrnoException).code
    if (!listingOnly || (code !== 'EACCES' && code !== 'EPERM')) return false
    issues.push({ path: parts.join('/'), reason: 'permission' })
    return true
  }
  const rows: InventoryRow[] = []
  const identity = options.identities ? await inventoryIdentities() : undefined
  const scope = await fileIdentityScope(canonical, identity?.aliases)

  async function walk(parts: string[], visible: VisibleFolder): Promise<void> {
    const dir = await checkedDirectory(root, parts)
    const entries = (await readdir(dir, { withFileTypes: true })).filter(entry => {
      if (entry.name.startsWith('.') || !(entry.isFile() || entry.isDirectory())) return false
      if (entry.isDirectory() ? PROJECT_EXCLUSIONS.has(entry.name.toLowerCase()) : isIgnoredFile(entry.name)) return false
      // macOS accepts names which the project protocol cannot address. Never translate
      // separators, write to a lookalike or omit such an original from a transfer.
      if (projectSegment(entry.name)) return true
      if (!listingOnly) throw invalidEntry()
      issues.push({ path: [...parts, entry.name].join('/'), reason: 'name' })
      return false
    })
    entries.sort((a, b) => a.name.localeCompare(b.name))
    const folders: VisibleFolder[] = []
    for (let i = 0; i < entries.length; i += 32) {
      const batch = await Promise.all(entries.slice(i, i + 32).map(async entry => {
        const title = entry.name
        const path = [...parts, title].join('/')
        const full = join(dir, title)
        const item = await projectEntry(canonical, full, scope).catch(error => {
          if (!denied(error, [...parts, title])) throw error
          return undefined
        })
        if (!item) return
        const { info, physical } = item
        const hidden = visible.meta.view[title] === 'hidden'
        const child = info.isDirectory() && (!hidden || mode === 'transfer') ? await readDirMeta(root, full) : undefined
        const fileId = identity ? await identity(physical) : undefined
        const preview = options.readPreview
        const details = preview && !hidden && info.isFile() ? await preview(canonical, full, physical, info, scope) : undefined
        const row: InventoryRow = {
          path, title, bytes: Number(info.size), mtime: Number(info.mtimeNs) / 1e6,
          ...(listingOnly && { changedAt: Number(info.ctimeNs / 1000000n) }),
          ...(fileId && { fileId }),
          ...(info.isDirectory() ? { dir: true } : {}),
          ...(hidden ? { hidden: true } : {}),
          ...(visible.meta.view[title] === 'tree' && { treeOnly: true }),
          ...(child?.theme ? { theme: child.theme } : {}),
          ...details,
        }
        return { row, child }
      }))
      for (const item of batch) {
        if (!item) continue
        rows.push(item.row)
        if (!item.row.dir || (options.depth !== undefined && parts.length + 1 >= options.depth)) continue
        if (options.near !== undefined && options.near !== item.row.path && !options.near.startsWith(item.row.path + '/')) {
          if (item.child) partial = true
          continue
        }
        const next = [...parts, item.row.title]
        if (item.child) folders.push({ parts: next, meta: item.child })
      }
    }
    for (const folder of folders) {
      try { await walk(folder.parts, folder) }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !denied(error, folder.parts)) throw error
      }
    }
  }

  const base = start ?? { parts: [], meta: await readDirMeta(root, root) }
  await walk(base.parts, base)
  return { rows, partial, issues: issues.sort((a, b) => a.path.localeCompare(b.path)) }
}

/**
 * Read only the destination's immediate entries, with the tree's visibility rules.
 * @param root Authorized project already held by the move.
 * @param folder Project-relative address, or the empty project root.
 * @returns One level, with full project-relative paths and no content previews.
 */
export async function deskInventory(root: string, folder: string) {
  const parts = folder ? projectParts(folder) : []
  const meta = await readDirMeta(root, await checkedDirectory(root, parts))
  return (await inventory(root, root, { depth: parts.length + 1 }, 'display', { parts, meta })).rows
}

/**
 * A project transfer needs hidden entries and actual file identities from the same walk.
 * @param root - Directory being transferred.
 * @param originalRoot - Original project root used to resolve existing references.
 * @returns Entries, including ones hidden from the current canvas.
 */
export function transferInventory(root: string, originalRoot = root): Promise<{ rows: InventoryRow[] }> {
  return inventory(root, originalRoot, { identities: true }, 'transfer')
}

/**
 * Enumerate the original project entries used by the tree and the assistant.
 * @param root Authorized project directory.
 * @param options A shallow tool request need not descend into untouched directories.
 * @returns Real rows, including hidden entries for the tree's recovery menu.
 */
export async function workspaceInventory(root: string, options: InventoryOptions = {}): Promise<InventoryRow[]> {
  // [设计意图] 作品号和目录项必须来自同一次完整保存。原子替换期间，新文件已经
  // 可见，读者手里的旧身份清单却还没有它。不能把这种过渡状态当作原件被删除。
  // 需要作品号的读取与编辑共用项目队列，跨项目独立。纯路径查询不占用写入队列。
  const list = async (canonical: string) => (await inventory(root, canonical, options, 'tree')).rows
  return options.identities ? withProjectLock(root, list) : list(await realpath(root))
}

/**
 * [设计意图] 回到房间要能看见外部修改，也要避免每次聚焦都重新打开整间房的文字。
 * 目录与身份每次实查，只复用上一份清单中同一项目、同一原件、同一文件状态的短预览。
 * 有界内存随路由卸载而释放，不写入项目。读取出错不记忆，下一次有机会恢复。
 * @returns One reader per registered tree route. It never supplies an original for editing.
 */
export function createInventoryReader(): (root: string, near?: string) => Promise<{ rows: InventoryRow[]; issues: InventoryIssue[]; partial?: boolean }> {
  let previous = new Map<string, Preview>()
  // Targeted reads can share the current read transaction. Close admission
  // before releasing the lock so a queued write never overlaps its readers.
  const scanning = new Map<string,{canonical:string;readers:Set<Promise<unknown>>}>()
  return async (root: string, near?:string) => {
    const last = previous
    const next = new Map<string, Preview>()
    const readPreview: ReadExcerpt = async (canonical, full, physical, info, scope) => {
      if (!hasPreview(full)) return
      const key = stamp(physical, info)
      const text = last.get(key) ?? await readFileExcerpt(canonical, full, physical, info, scope)
      if (text !== undefined && next.size < 4096) next.set(key, text)
      return text
    }
    const list = (canonical:string) =>
      inventory(root, canonical, { identities: true, readPreview, ...(near !== undefined && { near }) }, 'display')
    if (near !== undefined && scanning.has(root)) {
      const canonical = await realpath(root)
      const scan = scanning.get(root)
      if (scan?.canonical === canonical && scan.readers.size < 4) {
        const portion = list(canonical)
        scan.readers.add(portion)
        try { return await portion }
        finally { scan.readers.delete(portion) }
      }
    }
    const result = await withProjectLock(root, async canonical => {
      if (near !== undefined) return list(canonical)
      const readers = new Set<Promise<unknown>>()
      scanning.set(root, {canonical,readers})
      try { return await list(canonical) }
      finally {
        scanning.delete(root)
        await Promise.allSettled(readers)
      }
    })
    if (!result.partial) previous = next
    return result
  }
}
