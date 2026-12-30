/** Check the work behind file and folder shortcuts, without reading unrelated project contents. */
import { join } from 'node:path'
import { preserveWorkIdentity, workIdentity } from './document-identity.ts'
import { checkedDirectory, occupiedEntry, projectEntry, projectParts } from './project-files.ts'

type Fields = Record<string, unknown>
const record = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value)

interface Original {
  readonly path: string
  readonly fileId?: string | undefined
  readonly folder?: boolean
}

interface Link extends Original {
  key: string
  ref: Fields
  folder: boolean
}

/** @returns File and folder references in live or disconnected layouts, without opening the files. */
export function* fileLinks(store: Fields): Generator<Link> {
  for (const [scope, value] of Object.entries(store)) {
    if (!scope.startsWith('noven.sp3:') || !record(value) || !record(value.layout)) continue
    for (const entries of Object.values(value.layout)) {
      if (!Array.isArray(entries)) continue
      for (const row of entries) {
        if (!record(row) || !row.isPortal || !record(row.portalTarget)) continue
        const ref = row.portalTarget
        if (ref.kind !== 'sticker' || typeof ref.id !== 'string' || !/^(file|dir)-/.test(ref.id)) continue
        const folder = ref.id.startsWith('dir-')
        const fileId = typeof ref.fileId === 'string' ? ref.fileId : undefined
        yield { key: JSON.stringify([row.id, ref.id, fileId]), ref, folder, fileId, path: ref.id.slice(folder ? 4 : 5) }
      }
    }
  }
}

async function physical(root: string, at: string, link: Original, allowTrash: boolean) {
  try {
    const held = allowTrash && link.path.startsWith('.noven/trash/')
    const names = held ? ['.noven', ...projectParts(link.path.slice(7))] : projectParts(link.path)
    const leaf = names.pop()!
    const file = join(await checkedDirectory(at, names), leaf)
    const item = await projectEntry(root, file)
    if (item && (link.folder === undefined || item.info.isDirectory() === link.folder)) return item.physical
  } catch (error) {
    if (!['ENOENT', 'EINVAL', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  }
}

async function matches(root: string, at: string, link: Original, allowTrash = true) {
  if (!link.fileId) return false
  const key = await physical(root, at, link, allowTrash)
  return !!key && (await workIdentity(key)).id === link.fileId
}

/**
 * [设计意图] 只校验新增和改挂的入口。选中后到真正保存前，原件也可能被替换。
 * 老链接缺失时，仍允许移动、调整大小或移除。不能为了保存别的物件去认领同名作品。
 * 排版层交来的作品号只作比对，不能当作磁盘路径或直接写入本机身份记录。
 * @param root Serialized project directory.
 * @param before Complete stored layout.
 * @param next Proposed layout after applying only the author's edits.
 */
export async function checkNewLinks(root: string, before: Fields, next: Fields): Promise<void> {
  const existing = new Set(Array.from(fileLinks(before), link => link.key))
  for (const link of fileLinks(next)) {
    if (!existing.has(link.key) && !await matches(root, root, link, false)) throw occupiedEntry()
  }
}

/** @returns The stale links that must not follow an unrelated work into the trash or another folder. */
export async function staleLinks(root: string, store: Fields, from: string) {
  const stale = new Set<Fields>()
  for (const link of fileLinks(store)) {
    if (!link.fileId || (link.path !== from && !link.path.startsWith(from + '/'))) continue
    if (!await matches(root, root, link)) stale.add(link.ref)
  }
  return stale
}

/**
 * A project move changes the root used to scope physical IDs. Match each link against
 * the original inode at the new location, or the retained source of a verified volume copy.
 * Missing and unverified links remain missing. No project files are edited here.
 * @param store Layout that moved with this project.
 * @param from Original canonical root.
 * @param to New canonical root.
 * @param copied Whether the transfer still holds both verified copies.
 * @param files Registered originals and revisions that travel with the move.
 * @param folder Optional old and new relative folder names for a move between projects.
 */
export async function carryLinkedWorks(
  store: Fields, from: string, to: string, copied: boolean, files: readonly Original[] = [],
  folder?: { origin: string; target: string },
) {
  for (const file of [...files, ...fileLinks(store)]) {
    if (!file.fileId) continue
    if (folder && file.path !== folder.target && !file.path.startsWith(folder.target + '/')) continue
    const source = folder && copied ? { ...file, path: folder.origin + file.path.slice(folder.target.length) } : file
    if (!await matches(from, copied ? from : to, source)) continue
    const key = await physical(to, to, file, true)
    if (key) await preserveWorkIdentity(key, file.fileId)
  }
}
