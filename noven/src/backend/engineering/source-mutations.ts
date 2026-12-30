/**
 * [设计意图] 工程副本和正式原件共用文稿保存、引用搬移与可还原的废纸篓。
 * 缺失只表示经逐级检查后确实空缺。权限、类型、目录身份变化绝不能被当成可新建。
 */
import { basename, dirname, join, relative, sep } from 'node:path'
import { mkdir, rmdir } from 'node:fs/promises'
import {
  checkedDirectory,
  checkedProjectEntry,
  createProjectBytes,
  entryInfo,
  projectDirectoryId,
  projectFileId,
  projectName,
  projectParts,
  assertMovableDirectory,
  saveDocumentText,
} from 'noven-ledger'
import {
  projectTrash,
  type OriginalPlacement,
} from 'noven-ledger/workspace'
import type { WorkHost } from 'noven-host'
import { relocate,rememberOriginal } from '../workspace/relocate.ts'
import { EngineeringError } from './native.ts'
import { fingerprint, loadSource, type SourceFile } from './source.ts'

export function stamp(file: SourceFile) {
  return { fileId: file.fileId, hash: fingerprint([file.content]), mode: file.mode }
}
export type Stamp = ReturnType<typeof stamp>
export function matches(file: SourceFile | undefined, expected: Stamp | undefined) {
  if (!file || !expected) return file === expected
  return file.fileId === expected.fileId && file.mode === expected.mode && fingerprint([file.content]) === expected.hash
}
export function stale(): never {
  throw new EngineeringError('staleFile')
}

export async function slot(root: string, path: string) {
  const parts = projectParts(path)
  for (const part of parts) {
    projectName(part)
    if (/^(?:con|prn|aux|nul|(?:com|lpt)[1-9])(?:\.|$)/i.test(part)) throw new EngineeringError('invalid')
  }
  const name = parts.pop()!
  const parents = new Map<string, string>()
  let dir = root
  for (const part of parts) {
    const next = join(dir, part)
    if (!(await entryInfo(next))) break
    dir = await checkedDirectory(dir, [part])
    const id = await projectDirectoryId(dir)
    if (!id || (await entryInfo(join(dir, '.git')))) stale()
    parents.set(dir, id)
  }
  const target = join(root, path)
  let file: SourceFile | undefined
  if (parts.length === parents.size && (await entryInfo(target))) {
    file = await loadSource(root, target, path, dir, name)
    if (!file) throw new EngineeringError('unsupported')
  }
  return { root, path, target, parents, file }
}
export type Slot = Awaited<ReturnType<typeof slot>>
export function proof(place: Slot) {
  return [place.path, [...place.parents], place.file && stamp(place.file)]
}

export interface Writer {
  host: WorkHost
  created: Map<string, string>
  folder?(path: string, id: string): Promise<void>
  check(): void
}

async function verify(place: Slot, writer: Writer) {
  const now = await slot(place.root, place.path)
  if (!matches(now.file, place.file && stamp(place.file))) stale()
  if (now.parents.size !== place.path.split('/').length - 1) stale()
  for (const [dir, id] of now.parents) {
    if ((place.parents.get(dir) ?? writer.created.get(dir)) !== id) stale()
  }
  writer.check()
}

async function ensureParent(place: Slot, writer: Writer) {
  let dir = place.root
  for (const part of projectParts(place.path).slice(0, -1)) {
    dir = join(dir, part)
    const id = place.parents.get(dir) ?? writer.created.get(dir)
    if (!id) {
      writer.check()
      await mkdir(dir)
      const identity = (await projectDirectoryId(dir)) ?? stale()
      writer.created.set(dir, identity)
      await writer.folder?.(relative(place.root, dir).split(sep).join('/'), identity)
    } else if ((await projectDirectoryId(dir)) !== id) stale()
  }
  await verify(place, writer)
}

// Never recursively remove a folder. The author may have reused it, added a work or mounted it separately.
export async function releaseFolders(host: WorkHost, root: string, folders: [string, string][]) {
  for (const [path, id] of [...folders].reverse()) {
    try {
      const dir = await checkedDirectory(root, projectParts(path))
      await assertMovableDirectory(dir, host)
      if ((await projectDirectoryId(dir)) === id) await rmdir(dir)
    } catch {
      /* Keep any folder we cannot positively identify as ours and empty. */
    }
  }
}

export async function writeText(
  writer: Writer,
  place: Slot,
  text: string,
  mode = 0o644,
  prepare?: (id: string) => Promise<void>,
) {
  if (place.file) {
    const { file } = place
    await verify(place, writer)
    await saveDocumentText(place.root, file.file, file.content, text, file.fileId, writer.host, writer.check)
    return
  }
  await ensureParent(place, writer)
  await createProjectBytes(place.target, Buffer.from(text), {
    mode,
    async prepare(temp) {
      if (prepare) await prepare((await projectFileId(place.root, temp)) ?? stale())
    },
    authorize: () => verify(place, writer),
  })
}

export async function rememberPlacement(source: Slot) {
  return rememberOriginal(source.root,source.target)
}

export async function moveSource(writer: Writer, source: Slot, dest: Slot, restore?: OriginalPlacement) {
  if (!source.file || dest.file || source.root !== dest.root) stale()
  await ensureParent(dest, writer)
  const selected = await checkedProjectEntry(source.root, source.target, source.file.fileId)
  await relocate(
    source.root,
    source.target,
    dest.target,
    selected,
    restore ? { unwrapped: false, restore } : undefined,
    async () => {
      await verify(dest, writer)
      await verify(source, writer)
    },
  )
}

export async function discardSource(writer: Writer, place: Slot) {
  if (!place.file) stale()
  await verify(place, writer)
  const result = await projectTrash(
    place.root,
    { op: 'trash', paths: [place.path], fileIds: [place.file.fileId] },
    writer.host,
    () => verify(place, writer),
  )
  return result.added?.[0]?.id ?? stale()
}

export async function discarded(root: string, path: string, expected: Stamp) {
  const { items } = await projectTrash(root)
  const item = items.find((row) => row.originPath === path && row.fileId === expected.fileId && !row.isDir && !row.web)
  if (!item) stale()
  const dir = await checkedDirectory(root, ['.noven', 'trash', item.id])
  const file = await loadSource(root, join(dir, item.name), path, dir, item.name)
  if (!file || !matches(file, expected)) stale()
  return { id: item.id, file }
}

export async function restoreSource(writer: Writer, place: Slot, expected: Stamp) {
  if (place.file) stale()
  const { id, file } = await discarded(place.root, place.path, expected)
  await ensureParent(place, writer)
  await projectTrash(place.root, { op: 'restore', id }, writer.host, async (from, to) => {
    if (from !== file.file || to !== place.target) stale()
    await checkedDirectory(place.root, ['.noven', 'trash', id])
    if (!matches(await loadSource(place.root, from, place.path, dirname(from), basename(from)), expected)) stale()
    await verify(place, writer)
  })
}
