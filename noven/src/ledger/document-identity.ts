/** Local draft identity across a verified atomic save, without modifying the work's format. */
import { open, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  identityFolder, rememberMultipleNames, insideDirectory, invalidEntry, occupiedEntry, physicalFileId, projectEntry,
  projectFileId, readProjectText, replaceProjectText, withStorageQueue,
} from './project-files.ts'
import { currentProjectId, projectPointers } from './host-projects.ts'
import { readMediaRange } from './media-range.ts'

interface DocumentIdentity {
  readonly physical: string
  readonly id: string
  readonly alias: string | undefined
}

/** [设计意图] 保存通过原子替换延续同一个作品，读取的两次核对不能跨过这次替换。
 * 共用原有的单文件队列，不阻塞别的文件。外部程序不受队列约束，仍须核实原件身份和内容。 */
function withDocument<T>(path: string, action: () => Promise<T>) {
  return withStorageQueue('document:' + path, action)
}

/**
 * Resolve a project-relative document to its continuing local identity.
 * @param root Canonical project directory.
 * @param path Checked absolute work path.
 * @returns Local identity retained by edits. Reading creates no files.
 */
export async function documentIdentity(root: string, path: string): Promise<DocumentIdentity | undefined> {
  const physical = await projectFileId(root, path)
  if (physical) return workIdentity(physical)
}

/** File timestamps come from the same entry as its identity, including external in-place changes.
 * @param info Metadata observed by the project reader.
 * @returns A local version and the first time it could have been seen, in milliseconds.
 */
export function documentVersion({ctimeNs,mtimeNs,size}:import('node:fs').BigIntStats){
  return {revision:[mtimeNs,ctimeNs,size].join('-'),changedAt:Number((mtimeNs>ctimeNs?mtimeNs:ctimeNs)/1000000n)}
}

/**
 * Read a complete editable original without accepting a concurrent replacement.
 * @param root Canonical project directory.
 * @param path File below a verified parent.
 * @returns Text, stable identity and the version observed on both sides of the read.
 */
export async function readDocumentText(root: string, path: string): Promise<{ content: string | null; fileId: string | undefined; version?: ReturnType<typeof documentVersion> }> {
  return withDocument(path, async () => {
    const loaded = await projectEntry(root, path)
    if (loaded && !loaded.info.isFile()) throw invalidEntry()
    const version = loaded && documentVersion(loaded.info)
    const content = await readProjectText(path)
    const current = await projectEntry(root, path)
    if (loaded?.physical !== current?.physical || !!loaded !== (content !== null) ||
      (current && version?.revision!==documentVersion(current.info).revision)) throw occupiedEntry()
    return { content, fileId: loaded && (await workIdentity(loaded.physical)).id, ...(version && {version}) }
  })
}

/**
 * Follow a verified replacement recorded by the document editor.
 * @param physical Identifier obtained from the selected file's filesystem attributes.
 * @returns The work behind one already checked physical entry, including a relocated folder.
 */
export async function workIdentity(physical: string): Promise<DocumentIdentity> {
  const dir = await identityFolder()
  return resolveIdentity(physical, dir ? join(dir, physical) : undefined)
}

/** A selected original is no longer here. A user can reselect it without overwriting the replacement. */
export class SelectionChanged extends Error {
  /** Conflict code shared with file operations that would replace another original. */
  readonly code = 'EEXIST'
  constructor() { super('Original has changed. Select it again.') }
}

/**
 * [设计意图] 点击菜单和轮到这次操作之间，原路径可能已被另一件作品占用。
 * 在同一项目队列里核对选择时的作品号。正常保存延续身份，外部同名替换则拒绝。
 * 没有选中对象、明确给出当前路径的指令仍按路径执行，不为此扫描项目。
 * @param root Project owning the selection.
 * @param path Absolute entry under a checked parent.
 * @param expected Identity captured when selecting, if this action came from a selection.
 * @returns The verified entry's current metadata.
 */
export async function checkedProjectEntry(root: string, path: string, expected?: unknown): Promise<import('node:fs').BigIntStats> {
  const item = await projectEntry(root, path)
  if (expected !== undefined) {
    if (typeof expected !== 'string' || !expected) throw invalidEntry('Invalid selection')
    if (!item || (await workIdentity(item.physical)).id !== expected) throw new SelectionChanged()
  }
  if (!item) throw invalidEntry('Missing project entry')
  return item.info
}

/** @returns A per-listing resolver. Only previously replaced files need a second read. */
export async function inventoryIdentities() {
  const dir = await identityFolder()
  const aliases = new Set(dir ? await readdir(dir) : [])
  const identify = async (physical: string) => dir && aliases.has(physical)
    ? (await resolveIdentity(physical, join(dir, physical))).id : physical
  return Object.assign(identify, { aliases })
}

async function recordIdentity(token: string, id: string) {
  const dir = await identityFolder(true)
  if (!dir) throw occupiedEntry()
  const alias = join(dir, token)
  await replaceProjectText(alias, null, id)
  return alias
}

/** Record only a verified move. Conflicting identities must never be replaced. */
export async function preserveWorkIdentity(physical: string, id: string) {
  const current = await workIdentity(physical)
  if (current.id === id) return
  if (current.alias) throw occupiedEntry()
  await recordIdentity(physical, id)
}

async function resolveIdentity(physical: string, alias?: string) {
  const stored = alias ? await readProjectText(alias) : null
  if (stored !== null && !/^[a-f0-9]{64}$/u.test(stored)) throw invalidEntry('Invalid document identity')
  return { physical, id: stored ?? physical, alias: stored ? alias : undefined }
}

/**
 * [设计意图] 用户和管家写的是同一件作品，原子替换不能让未提交的草稿掉队。
 * 只在实际替换时把新文件号关联到旧作品号。两者都是项目内的摘要，不存正文或文件名。
 * 旧关联在成功后才退场，中断最多留下无主摘要。不能凭路径或相同正文推断两个文件相同。
 * @param root Serialized project.
 * @param path Checked absolute work path.
 * @param base Exact previous text or null for a new file.
 * @param content Complete replacement.
 * @param expected Identity from the editor if it has loaded this work.
 * @param host Current project mounts for an edit visible through more than one project.
 * @param authorize Optional live grant checked at the final link or rename.
 * @returns The work identity of the submitted text.
 */
export async function saveDocumentText(
  root: string, path: string, base: string | null, content: string, expected?: string, host: object = {}, authorize?: () => void,
): Promise<string | undefined> {
  if (base === null) {
    if (expected) throw occupiedEntry()
    return withDocument(path, async () => {
      await replaceProjectText(path, null, content, { authorize })
      return projectFileId(root, path)
    })
  }
  const roots = new Set([root])
  for (const owner of await projectPointers(host)) {
    if (owner.root !== root && insideDirectory(owner.root, path) && await currentProjectId(owner)) roots.add(owner.root)
  }
  return retainIdentity([...roots], path, (prior, prepare) => {
    if (expected && expected !== prior.id) throw occupiedEntry()
    return replaceProjectText(path, base, content, { root, fileId: prior.physical, prepare, authorize })
  })
}

// [设计意图] 同一文件可以从内、外两个项目打开。人和助手共用一次原子替换。
// 以真实文件路径串行，按同一份源文件属性延续各自的引用，失败只撤掉本次的登记。
async function retainIdentity(
  roots: readonly string[], path: string,
  write: (prior: DocumentIdentity, prepare: (temp: string) => Promise<void>) => Promise<void>,
) {
  return withDocument(path, async () => {
    const entry = await projectEntry(roots[0]!, path)
    if (!entry?.info.isFile()) throw occupiedEntry()
    const first = await workIdentity(entry.physical)
    const cleanup: string[] = []
    const previous: string[] = []
    try {
      await write(first, async temp => {
        await rememberMultipleNames(entry.info)
        for (const root of roots) {
          const prior = root === roots[0] ? first : await workIdentity(await physicalFileId(root, path, entry.info))
          const token = await projectFileId(root, temp)
          if (!token) throw occupiedEntry()
          cleanup.push(await recordIdentity(token, prior.id))
          if (prior.alias) previous.push(prior.alias)
        }
      })
      cleanup.splice(0, cleanup.length, ...previous)
      return first.id
    } finally {
      for (const alias of cleanup) await unlink(alias).catch(() => undefined)
    }
  })
}

/**
 * Keep a host file edit on the same original as a save in the workspace editor.
 * @param roots Serialized, verified projects containing this file.
 * @param path Checked local destination.
 * @param staged Private replacement file on the same volume.
 * @param publish Filesystem continuation that rechecks the original before replacing it.
 */
export async function retainDocumentOnEdit(
  roots: readonly string[], path: string, staged: string, publish: () => Promise<void>,
): Promise<void> {
  if (!roots.length) return publish()
  await retainIdentity(roots, path, async (_, prepare) => {
    await prepare(staged)
    await publish()
  })
}

/**
 * [设计意图] 打开预览和真正点击播放之间，旧路径可能已经换了一份作品。
 * 在同一打开的文件上检查身份并读取字节，防止检查和读取之间因路径替换而读错。
 * 网页自己的相对资源没有独立选择，继续按工作区已有的目录范围读取。
 * @param root Authorized owning project.
 * @param file Real path inside that project.
 * @param expected The original selected in the requesting window, if any.
 * @param header Range requested by a preview.
 * @param headOnly Skip the file payload.
 * @param tail Presentation-only bytes, never written to disk.
 * @returns A media response, or no result if this is now a different file.
 */
export async function readOriginalRange(root: string, file: string, expected: string | null,
  header: string | null, headOnly = false, tail?: Buffer): Promise<Awaited<ReturnType<typeof readMediaRange>> | undefined> {
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat({ bigint: true })
    if (!info.isFile() || (expected !== null && (await workIdentity(await physicalFileId(root, file, info))).id !== expected)) return
    return await readMediaRange(handle, Number(info.size), header, headOnly, tail)
  } finally { await handle.close() }
}

/**
 * Read the selected file through the same identity check used for streaming.
 * @param root Authorized directory of the selected project.
 * @param file Checked absolute path of the original file.
 * @param expected The selected identity, or null for a read without an identity constraint.
 * @returns The complete bytes of the selected original, without any preview suffix.
 */
export async function readOriginalFile(root: string, file: string, expected: string | null): Promise<Buffer<ArrayBuffer> | undefined> {
  return (await readOriginalRange(root, file, expected, null))?.bytes
}
