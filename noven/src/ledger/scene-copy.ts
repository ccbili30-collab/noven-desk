/**
 * [设计意图] 复制房间时让背景和配乐一起到新桌面。只认这次实际复制的原件，
 * 内部素材改指向副本，外部素材保留原来引用。改过名看编号，失联不认同名替代。
 * 只接收原件和主题目录的独立设置，项目默认和对话装饰不参与复制。
 * @module noven-ledger/scene-copy
 */
import type { BigIntStats } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { readDirMeta } from './directory-meta.ts'
import { inventoryIdentities } from './document-identity.ts'
import { fileIdentityScope, occupiedEntry, physicalFileId, projectEntry } from './project-files.ts'
import type { ProjectChange } from './project-mutations.ts'
import { sceneOverride, sceneOwnerKey, type SceneObject } from './scene-document.ts'
import { readSceneSnapshot } from './scene-storage.ts'

function pathIn(root: string, file: string) {
  return relative(root, file).split(sep).join('/')
}

/**
 * @param root Authorized canonical project.
 * @param source Absolute entry selected for this copy.
 * @param destination Actual chosen name for the new entry.
 * @param staged Complete contents awaiting publication.
 * @param originals File attributes observed by the same copy operation.
 * @returns A conditional change for the copied parts only.
 */
export async function prepareSceneCopy(
  root: string, source: string, destination: string, staged: string, originals: ReadonlyMap<string, BigIntStats>,
): Promise<ProjectChange | undefined> {
  const { document, write, undo } = await readSceneSnapshot(root)
  if (!Object.keys(document.tabs).length) return
  const identify = await inventoryIdentities()
  const scope = await fileIdentityScope(root, identify.aliases)
  const assets = new Map<string, string>()
  const owners = new Map<string, SceneObject>()
  for (const [file, info] of originals) {
    const id = await identify(await physicalFileId(root, file, info, scope))
    if (info.isFile()) assets.set(id, file)
    const own = sceneOverride(document, sceneOwnerKey(id, info.isDirectory()), pathIn(root, file))
    if (!own || (info.isDirectory() && !(await readDirMeta(root, file)).theme?.enabled)) continue
    owners.set(file, own)
  }
  if (!owners.size) return

  async function copied(file: string) {
    const offset = relative(source, file)
    const entry = await projectEntry(root, join(staged, offset), scope)
    if (!entry || entry.info.isDirectory() !== originals.get(file)?.isDirectory()) throw occupiedEntry()
    return { path: pathIn(root, join(destination, offset)), fileId: await identify(entry.physical) }
  }

  async function asset<T extends { path: string; fileId?: string }>(value: T) {
    const file = value.fileId ? assets.get(value.fileId) : join(root, value.path)
    if (!file || !originals.get(file)?.isFile() || (!value.fileId && pathIn(root, file) !== value.path)) return value
    return { ...value, ...await copied(file) }
  }

  const tabs = { ...document.tabs }
  for (const [file, own] of owners) {
    const key = sceneOwnerKey((await copied(file)).fileId, originals.get(file)!.isDirectory())
    if (Object.hasOwn(tabs, key)) throw occupiedEntry()
    tabs[key] = {
      ...own,
      ...(own.surface?.kind === 'image' && { surface: await asset(own.surface) }),
      ...(own.audio && { audio: await asset(own.audio) }),
    }
  }
  return { async commit() { await write({ ...document, tabs }) }, undo }
}
