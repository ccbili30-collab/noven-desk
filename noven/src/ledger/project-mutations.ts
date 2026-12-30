/**
 * [设计意图] 目录、排版和作品都属于同一个项目。写入按真实项目排队，不按编辑器、
 * 画布或作品编号分组。先在同一卷的私有目录准备，再把成品交给项目。
 * 写入结束即释放占用，异步事件不能继承已经失效的写入时段。
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  entryInfo, occupiedEntry, PROJECT_EXCLUSIONS, projectDirectoryId, projectName, suffixedName, withStorageQueue,
} from './project-files.ts'

// Moving between projects can read both inventories while holding both queues.
const held = new AsyncLocalStorage<readonly { root: string; active: boolean }[]>()

/** A prepared metadata update can be reversed if a later step of a move fails. */
export interface ProjectChange {
  commit(): Promise<void>
  undo(): Promise<void>
}

/**
 * Serialize project mutations while allowing an edit to save its nested changes.
 * @param projectRoot Authorized directory, which may have different absolute spellings.
 * @param fn A single read-modify-write operation, including nested editor calls.
 * @returns The committed result for this project.
 */
export async function withProjectLock<T>(projectRoot: string, fn: (root: string) => Promise<T>): Promise<T> {
  const root = await realpath(projectRoot)
  const current = held.getStore() ?? []
  if (current.some(owner => owner.active && owner.root === root)) return fn(root)
  return withStorageQueue(root, () => {
    const owner = { root, active: true }
    return held.run([...current, owner], async () => {
      try { return await fn(root) } finally { owner.active = false }
    })
  })
}

/**
 * Isolate incomplete work until the destination is ready to receive it.
 * @param parent Existing, checked destination on the same volume.
 * @param purpose Origin of the temporary work.
 * @param prepare Build the unpublished contents and call check before moving them into place.
 * @returns The published result. Cleanup only removes the directory this invocation allocated.
 */
export async function withProjectStage<T>(
  parent: string, purpose: 'copy' | 'import' | 'create',
  prepare: (stage: string, check: () => Promise<void>) => Promise<T>,
): Promise<T> {
  const stage = await mkdtemp(join(parent, '.noven-' + purpose + '-'))
  const id = await projectDirectoryId(stage)
  if (!id) throw occupiedEntry()
  const check = async () => {
    if (await projectDirectoryId(stage) !== id) throw occupiedEntry()
  }
  try { return await prepare(stage, check) }
  finally {
    if (await projectDirectoryId(stage) === id) await rm(stage, { recursive: true })
  }
}

/**
 * Derive a portable folder name without changing the title inside a work.
 * @param name Work title or package suggestion. The original title remains untouched.
 * @returns A visible, portable folder name with room for disambiguation.
 */
export function sanitizeDirName(name: string): string {
  const cleaned = name
    .replace(/[/\\:*?"<>|]/gu, '·')
    .replace(/[\u0000-\u001f\p{Cf}]/gu, '')
    .replace(/^[.\s]+|[.\s]+$/gu, '')
  const stem = suffixedName(cleaned || '作品', '', true).replace(/[.\s]+$/gu, '')
  const reserved = PROJECT_EXCLUSIONS.has(stem.toLowerCase()) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:[.]|$)/iu.test(stem)
  return projectName(reserved ? suffixedName('_' + stem, '', true) : stem)
}

/**
 * Find a vacant sibling without combining the contents of existing folders.
 * @param parent Checked destination directory.
 * @param name Suggested leaf, already checked or derived from a title.
 * @returns A free path. Publication must still refuse any intervening collision.
 */
export async function vacantFolder(parent: string, name: string): Promise<string> {
  projectName(name)
  for (let i = 1; ; i++) {
    const path = join(parent, i === 1 ? name : suffixedName(name, ' (' + i + ')', true))
    if (!await entryInfo(path)) return path
  }
}
