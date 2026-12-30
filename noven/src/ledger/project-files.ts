import { physicalKey } from './physical-key.ts'
import { invalidEntry } from './workspace-errors.ts'
export { invalidEntry } from './workspace-errors.ts'
/** File primitives for host actions on an already authorized project. */
import { resolveAppHome } from './app-paths.ts'
import { createHash, randomUUID } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { link, lstat, mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'

/**
 * Compare canonical paths on the same host, including volume and separator boundaries.
 * Callers resolving user selections must check links and identity before relying on this comparison.
 * @param root Authorized canonical parent.
 * @param path Canonical absolute location or destination with a verified parent.
 * @param includeRoot Whether the parent itself counts.
 * @returns True for contained locations.
 */
export function insideDirectory(root: string, path: string, includeRoot = false): boolean {
  const rel = relative(root, path)
  return (includeRoot || rel !== '') && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

const queues = new Map<string, Promise<unknown>>()

/**
 * Serialize read-modify-write operations on the same host-owned storage unit.
 * @param key A canonical project root for project actions, or the application settings file being changed.
 * @param fn A complete action, including the read of the prior state.
 * @returns This action's result. A failed action never blocks its successors.
 */
export async function withStorageQueue<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const task = (queues.get(key) ?? Promise.resolve()).then(fn)
  const tail = task.catch(() => undefined)
  queues.set(key, tail)
  try { return await task } finally { if (queues.get(key) === tail) queues.delete(key) }
}

/** Keep dependency and build artifact trees out of both the workspace listing and mutations. */
export const PROJECT_EXCLUSIONS = new Set([
  'node_modules', '__pycache__', 'venv',
  'dist', 'build', 'out', 'target', 'release', 'pods', 'deriveddata', 'vendor', 'coverage',
])

/**
 * Reject a write whose destination or original has changed.
 * @returns A conflict that leaves the current object intact.
 */
export function occupiedEntry(): Error {
  return Object.assign(new Error('Target already exists or changed'), { code: 'EEXIST' })
}

/**
 * Inspect the selected entry without following a symbolic link.
 * @param path Absolute candidate. Never follow its last component.
 * @returns Metadata or undefined for absence only.
 */
export async function entryInfo(path: string): Promise<import('node:fs').Stats | undefined> {
  try { return await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/**
 * [设计意图] 整个项目搬家，只需给原来的目录记一份地址沿革。旧地址只参与原件编号计算，
 * 绝不拿它打开文件或授予权限。一个项目一条记录，读目录既不写用户工程也不逐项登记。
 * @param directoryId Identity of the selected directory, verified by the caller.
 * @param create Create the verified parent directory only at commit time.
 * @returns The prior addresses, initial identity scope and exact conditional-write basis.
 */
export async function projectAddresses(directoryId: string, create = false): Promise<{
  path: string
  raw: string | null
  scope: string | undefined
  previous: string[]
}> {
  if (!/^[a-f0-9]{64}$/u.test(directoryId)) throw invalidEntry()
  const home = resolveAppHome()
  const parts = ['document-ids', 'projects']
  if (create) await mkdir(home, { recursive: true })
  const parent = await checkedDirectory(home, parts, create).catch(error => {
    if (create || error.code !== 'ENOENT') throw error
    return undefined
  })
  const path = join(home, ...parts, directoryId)
  const raw = parent ? await readProjectText(path) : null
  if (raw === null) return { path, raw, scope: undefined, previous: [] }
  const { scope, previous } = JSON.parse(raw)
  if (typeof scope !== 'string' || !isAbsolute(scope) || !Array.isArray(previous)
    || !previous.every(p => typeof p === 'string' && isAbsolute(p))) throw invalidEntry()
  return { path, raw, scope, previous }
}

/** Private alias directory. Looking up an identity never creates the directory. */
export async function identityFolder(create = false) {
  const home = resolveAppHome()
  if (create) await mkdir(home, { recursive: true })
  return checkedDirectory(home, ['document-ids'], create).catch(error => {
    if (create || error.code !== 'ENOENT') throw error
    return undefined
  })
}

export interface FileIdentityScope {
  readonly owner: string
  readonly aliases: ReadonlySet<string> | undefined
}

/** Resolve the first verified address and reuse the alias listing for the entire inventory. */
export async function fileIdentityScope(root: string, aliases?: ReadonlySet<string>): Promise<FileIdentityScope> {
  const directoryId = root && await projectDirectoryId(root)
  const owner = (directoryId && (await projectAddresses(directoryId)).scope) || root
  return { owner, aliases }
}

const multiple = (info: BigIntStats) => 'multi-' + createHash('sha256')
  .update([info.dev, info.ino, info.birthtimeNs].join('\0')).digest('hex')

// [设计意图] 两个磁盘名字共用一份内容时，删除或改写其中之一会改变剩余名字的链接数。
// 只在真正拆开前记住该磁盘对象曾有多个名字，不寻找兄弟、不写项目、不保存路径。
/** Remember a verified hard link before one name is removed or atomically replaced. */
export async function rememberMultipleNames(info: BigIntStats): Promise<void> {
  if (!info.isFile() || info.nlink < 2n || !info.ino) return
  const folder = await identityFolder(true)
  if (!folder) throw occupiedEntry()
  const marker = join(folder, multiple(info))
  const handle = await open(marker, 'wx', 0o600).catch(error => {
    if (error.code !== 'EEXIST') throw error
    return undefined
  })
  await handle?.close()
}

async function namedEntry(info: BigIntStats, aliases?: ReadonlySet<string>) {
  if (!info.isFile()) return false
  if (info.nlink > 1n) return true
  if (aliases) return aliases.has(multiple(info))
  const dir = await identityFolder()
  return !!dir && !!await entryInfo(join(dir, multiple(info)))
}

/**
 * Derive a local identifier from filesystem metadata.
 * @param root Authorized directory of the selected project.
 * @param file Checked absolute path of the original file.
 * @param info Filesystem metadata from the same observation or open handle.
 * @param scope Shared scope when processing many files from one project.
 * @returns The identifier of a checked entry or the actual handle being read.
 */
export async function physicalFileId(root: string, file: string, info: BigIntStats, scope?: FileIdentityScope): Promise<string> {
  const { owner, aliases } = scope ?? await fileIdentityScope(root)
  let alias = ''
  if (!info.ino) alias = root === owner ? file : join(owner, relative(root, file))
  else if (await namedEntry(info, aliases)) {
    // The parent itself is stable through a folder rename, including a trip to trash.
    const parent = await projectDirectoryId(dirname(file))
    if (!parent) throw occupiedEntry()
    alias = join(parent, basename(file))
  }
  return physicalKey(owner, info, alias)
}

/**
 * Read the physical identity and attributes of the same file or folder.
 * @param root Project directory included in the identity.
 * @param file Absolute child path.
 * @param scope Original project address verified for this inventory.
 * @returns File or directory information and a stable local digest from the same observation.
 */
export async function projectEntry(root: string, file: string, scope?: FileIdentityScope): Promise<{ physical: string; info: BigIntStats } | undefined> {
  const info = await lstat(file, { bigint: true }).catch(error => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (!info) return
  if (!info.isFile() && !info.isDirectory()) throw invalidEntry()
  const physical = await physicalFileId(root, file, info, scope)
  return { physical, info }
}

/**
 * Identify the directory itself across a rename, independently of its project-relative address.
 * @param path Absolute directory to inspect without following a replaced entry.
 * @returns A local identity, or null for a missing directory. An unreadable entry is not absence.
 */
export async function projectDirectoryId(path: string): Promise<string | null> {
  const entry = await projectEntry('', path)
  if (!entry) return null
  if (!entry.info.isDirectory()) throw invalidEntry()
  return entry.physical
}

/**
 * [设计意图] 草稿随原件搬家。文件系统的卷、文件号和创建时刻不随普通改名而变化。
 * 只向编辑器返回项目内标识，不在作品旁增设标记。多重硬链接用路径区分独立编辑目标。
 * 原子保存会替换文件，文稿服务在替换前延续已验证的身份，禁止用同名文件接管旧草稿。
 * @param root Canonical project owning the document.
 * @param file Checked absolute file name.
 * @returns A per-project identity for an ordinary file, or undefined for absence.
 */
export async function projectFileId(root: string, file: string): Promise<string | undefined> {
  const entry = await projectEntry(root, file)
  if (entry && !entry.info.isFile()) throw invalidEntry()
  return entry?.physical
}

/** @returns Whether this exact on-disk name can be addressed as one project path segment. */
export function projectSegment(name: string): boolean {
  return !!name && name !== '.' && name !== '..' && !/[/\\:\u0000-\u001f]/u.test(name)
}

/** @returns Whether this name can represent a real, user-visible project directory. */
export function projectFolderName(name: string): boolean {
  return projectSegment(name) && !name.startsWith('.') && !PROJECT_EXCLUSIONS.has(name.toLowerCase())
}

/**
 * Existing names are exact. Do not trim, translate separators or collapse dot segments.
 * @param path Untrusted relative user path, excluding app metadata.
 * @returns The individual, nonempty names.
 */
export function projectParts(path: unknown): string[] {
  if (typeof path !== 'string') throw invalidEntry()
  const parts = path.split('/')
  for (const [index, name] of parts.entries()) {
    // A terminal entry can be an ordinary file called "venv". Its real type is checked at the parent.
    if (index < parts.length - 1 ? !projectFolderName(name) : !projectSegment(name) || name.startsWith('.')) throw invalidEntry()
  }
  return parts
}

/**
 * Check a proposed name before allocating a new entry.
 * @param name One new portable file or folder name. Reject ambiguous names instead of shortening them.
 * @returns The name to use verbatim.
 */
export function projectName(name: unknown): string {
  if (typeof name !== 'string' || name.trim() !== name || /[?*"<>|\p{Cf}]|\.$/u.test(name)
    || Buffer.byteLength(name) > 255 || PROJECT_EXCLUSIONS.has(name.toLowerCase()) || projectParts(name).length !== 1) throw invalidEntry()
  return name
}

/**
 * Walk from the canonical root, checking parents before creating children.
 * @param root Authorized real directory.
 * @param parts Validated names or internal constants.
 * @param create Whether missing directories may be created.
 * @returns The checked directory, never a symbolic link.
 */
export async function checkedDirectory(root: string, parts: readonly string[], create = false): Promise<string> {
  let dir = root
  for (const part of parts) {
    if (!projectSegment(part) || PROJECT_EXCLUSIONS.has(part.toLowerCase())) throw invalidEntry()
    dir = join(dir, part)
    if (create) await mkdir(dir).catch(error => { if (error.code !== 'EEXIST') throw error })
    if (!(await lstat(dir)).isDirectory()) throw invalidEntry('Expected an ordinary directory')
  }
  return dir
}

/**
 * Decode the requested document without substituting invalid characters.
 * @param path A file in a checked directory.
 * @returns Exact UTF-8 text or null for absence. Invalid bytes must not be saved as replacement characters.
 */
export async function readProjectText(path: string): Promise<string | null> {
  const info = await entryInfo(path)
  if (!info) return null
  if (!info.isFile()) throw invalidEntry('Expected an ordinary file')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(path))
}

// The grant may be revoked while bytes are staged. Check again at the actual link or rename.
export type AuthorizePublication = () => void | Promise<void>

/**
 * [设计意图] 用户和管家都能改同一份文件。按读到的原文比较后再提交，
 * 新建用独占链接，替换保留权限。项目队列只串行化本宿主的操作，外部程序不共享锁。
 * 不能把缺失、无权限或读不全当作空文件覆盖。只有本次创建的临时文件可以清理。
 * @param path File in a checked parent.
 * @param expected Exact previous text, or null for exclusive creation.
 * @param text Complete new content.
 * @param source Optional original identity, preparation hook and last-moment authorization check.
 */
export async function replaceProjectText(path: string, expected: string | null, text: string, source?: { root: string; fileId: string; prepare?: (temp: string) => Promise<void>; authorize?: AuthorizePublication | undefined } | { authorize?: AuthorizePublication | undefined }): Promise<void> {
  const info = await entryInfo(path)
  const original = source && 'fileId' in source ? source : undefined
  const authorize = source?.authorize
  if (original && (expected === null || await projectFileId(original.root, path) !== original.fileId)) throw occupiedEntry()
  if (info && (!info.isFile() || expected === null)) throw occupiedEntry()
  if (!info && expected !== null) throw occupiedEntry()
  await publishFile(path, text, info?.mode, async temp => {
    if (expected === null) {
      if (authorize) await authorize()
      return link(temp, path)
    }
    await original?.prepare?.(temp)
    if (await readProjectText(path) !== expected || (original && await projectFileId(original.root, path) !== original.fileId)) throw occupiedEntry()
    if (authorize) await authorize()
    await rename(temp, path)
  })
}

async function publishFile<T>(path: string, data: string | Uint8Array, mode: number | undefined, publish: (temp: string) => Promise<T>) {
  const temp = join(dirname(path), '.noven-' + randomUUID() + '.tmp')
  const handle = await open(temp, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(data)
      if (mode !== undefined) await handle.chmod(mode & 0o777)
    } finally { await handle.close() }
    return await publish(temp)
  } finally {
    await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
}

/** Publish an immutable payload without ever replacing existing bytes.
 * @param path Exact, validated path in a checked directory.
 * @param data Full binary content.
 */
export async function createProjectBytes(path: string, data: Uint8Array, options?: {
  mode?: number; prepare?: (temp: string) => Promise<void>; authorize?: AuthorizePublication
}): Promise<void> {
  await publishFile(path, data, options?.mode, async temp => {
    await options?.prepare?.(temp)
    if (options?.authorize) await options.authorize()
    await link(temp, path)
  })
}

/**
 * Publish new bytes under an available name in the chosen directory.
 * @param directory Checked project directory on its storage queue.
 * @param name Requested portable name, including extension.
 * @param data Finished bytes of one independent work.
 * @param authorize Optional live permission check before publication.
 * @returns The actual new path, disambiguated without replacing an existing name.
 */
export async function createProjectFile(directory: string, name: string, data: Uint8Array, authorize?: () => void): Promise<string> {
  const path = join(directory, projectName(name))
  return publishFile(path, data, undefined, async temp => {
    for (let n = 1; ; n++) {
      authorize?.()
      const target = n === 1 ? path : join(directory, suffixedName(name, ' (' + n + ')'))
      try {
        await link(temp, target)
        return target
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  })
}

export type AuthorizeMove = (from: string, to: string) => void | Promise<void>

/**
 * Move one file or directory between checked parents under the project queue.
 * @param from Existing absolute path.
 * @param to Vacant absolute path. A file never replaces a sibling.
 * @param expected Object selected before a multi-step move or its rollback.
 */
export async function moveProjectEntry(from: string, to: string, expected?: BigIntStats, authorize?: AuthorizeMove): Promise<void> {
  if (from === to) return
  if (await entryInfo(to)) throw occupiedEntry()
  const source = await lstat(from, { bigint: true })
  if (expected && !sameEntry(source, expected)) throw occupiedEntry()
  if (authorize) await authorize(from, to)
  if (source.isDirectory()) {
    await rename(from, to)
    return
  }
  if (!source.isFile()) throw invalidEntry()
  await link(from, to)
  try {
    if (!sameEntry(await lstat(from, { bigint: true }), source)) throw occupiedEntry()
    await unlink(from)
  } catch (error) {
    const partial = await projectEntry('', to)
    if (partial && sameEntry(partial.info, source)) await unlink(to)
    throw error
  }
}

/**
 * A move or rollback may only take the same object, including after a temporary hard link.
 * @param current Identity at the latest location.
 * @param original Identity observed before staging.
 * @returns Whether the directory entry still points to the original filesystem object.
 */
export function sameEntry(current: BigIntStats, original: BigIntStats): boolean {
  return current.dev === original.dev && current.ino === original.ino && current.birthtimeNs === original.birthtimeNs
}

/**
 * Reserve room for a suffix in a portable file name, preserving a usable extension.
 * @param name Existing name.
 * @param suffix Short disambiguator.
 * @param isDir Dots inside directory names are part of their stem.
 * @returns A name no longer than 255 UTF-8 bytes.
 */
export function suffixedName(name: string, suffix: string, isDir = false): string {
  const extension = isDir ? '' : /\.novex\.zip$/iu.exec(name)?.[0] ?? extname(name)
  const ext = Buffer.byteLength(extension + suffix) < 251 ? extension : ''
  let stem = ''
  for (const c of name.slice(0, name.length - ext.length)) {
    if (Buffer.byteLength(stem + c + suffix + ext) > 255) break
    stem += c
  }
  if (!stem) throw invalidEntry()
  return stem + suffix + ext
}
