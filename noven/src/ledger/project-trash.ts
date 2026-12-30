/** A project owns one recoverable, physical trash directory. */
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rm, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { assertMovableDirectory } from './host-projects.ts'
import { editDeclaration, prepareChildChange, readDeclaration } from './directory-meta.ts'
import { checkedProjectEntry, SelectionChanged, workIdentity } from './document-identity.ts'
import { spokeNames, trashBatchLimit, type ProjectTrashItem } from './workspace-model.ts'
import { transferInventory } from './workspace-inventory.ts'
import { workspaceParent } from './workspace-parent.ts'
import { type AuthorizeMove, checkedDirectory, entryInfo, invalidEntry, physicalFileId, rememberMultipleNames, sameEntry, projectParts, replaceProjectText, suffixedName } from './project-files.ts'
import { withProjectLock } from './project-mutations.ts'
import { moveWithReferences, prepareSpatialPurge } from './spatial-references.ts'
import { prepareWebDiscard, restoreWeb } from './web-trash.ts'

import { idPattern, readTrashIndex, trashDir, trashPath } from './trash-index.ts'

async function validateBatch(root: string, paths: unknown, fileIds: unknown, host: object) {
  if (!Array.isArray(paths) || !paths.length || paths.length > trashBatchLimit) throw invalidEntry('Invalid trash paths')
  if (fileIds !== undefined && (!Array.isArray(fileIds) || fileIds.length !== paths.length ||
      new Set(paths).size !== paths.length || !Array.from(fileIds).every(id => typeof id === 'string' && id))) {
    throw invalidEntry('Invalid selection')
  }
  const added: { row: ProjectTrashItem; info: import('node:fs').BigIntStats }[] = []
  for (const raw of new Set(paths)) {
    const parts = projectParts(raw)
    const originPath = parts.join('/')
    if (added.some(({ row: r }) => r.originPath.startsWith(originPath + '/') || originPath.startsWith(r.originPath + '/'))) {
      throw invalidEntry('Overlapping trash paths')
    }
    const parent = await workspaceParent(root, parts)
    const name = parts.pop()!
    const path = join(parent, name)
    const info = await checkedProjectEntry(root, path, fileIds?.[added.length])
    const { theme, view } = await readDeclaration(root, parent)
    if (info.isDirectory()) {
      await assertMovableDirectory(path, host)
    }
    const parentId = parent !== root && !originPath.startsWith('.noven/')
      ? (await workIdentity(await physicalFileId(root, parent, await checkedProjectEntry(root, parent)))).id : undefined
    const row: ProjectTrashItem = {
      ...(parentId && { parentId }),
      id: randomUUID(), name, originPath, isDir: info.isDirectory(), trashedAt: Date.now(),
      ...(theme?.enabled && theme.spokes?.includes(name) ? { connected: true, position: spokeNames(theme).indexOf(name) } : {}),
      ...(theme?.omittedSpokes?.includes(name) && { connected: false }),
      ...(Object.hasOwn(view, name) ? { view: view[name] } : {}),
    }
    // The move keeps this selection, even for files with more than one name.
    const fileId = (await workIdentity(await physicalFileId(root, path, info))).id
    added.push({ row: { ...row, fileId }, info })
  }
  return added
}

async function discard(root: string, base: string, { row, info }: Awaited<ReturnType<typeof validateBatch>>[number], authorize?: AuthorizeMove) {
  const source = join(root, row.originPath)
  const parent = await workspaceParent(root, projectParts(row.originPath), { parentId: row.parentId })
  const meta = await prepareChildChange(root, parent, row.name)
  const dir = join(base, row.id)
  await mkdir(dir)
  try { await moveWithReferences(root, source, join(dir, row.name), meta.commit, undefined, info, authorize) }
  catch (error) { await rmdir(dir).catch(() => undefined); throw error }
}

// [设计意图] 先核原地址，只在位置变化时寻找实物。父目录单独入篓时等待它还原，
// 回来的名字可以变。确实已不存在的路径可以补建，不能对已有的另一间房作此推断。
async function restoreLocation(root: string, row: ProjectTrashItem, items: ProjectTrashItem[]) {
  const names = projectParts(row.originPath)
  const parts = names.slice(0, -1)
  if (row.parentId) {
    const current = await workspaceParent(root, names).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return undefined
    })
    if (current) {
      const info = await checkedProjectEntry(root, current)
      if ((await workIdentity(await physicalFileId(root, current, info))).id === row.parentId) return { parts, parent: current }
    }
    if (items.some(item => item.isDir && item.fileId === row.parentId)) throw invalidEntry('restoreParent')
    const matches = (await transferInventory(root)).rows.filter(item => item.dir && item.fileId === row.parentId)
    if (matches.length === 1) {
      const moved = projectParts(matches[0]!.path)
      const parent = await workspaceParent(root, [...moved, row.name], { parentId: row.parentId })
      return { parts: moved, parent }
    }
    if (items.some(item => item.isDir && row.originPath.startsWith(item.originPath + '/'))) throw invalidEntry('restoreParent')
    if (current || matches.length) throw invalidEntry('restoreLocationChanged')
  }
  return { parts, parent: await workspaceParent(root, names, { create: true }) }
}

async function restore(root: string, source: string, row: ProjectTrashItem, items: ProjectTrashItem[], info: import('node:fs').BigIntStats, authorize?: AuthorizeMove) {
  const { parent, parts } = await restoreLocation(root, row, items)
  let name = row.name
  for (let i = 2; await entryInfo(join(parent, name)); i++) name = suffixedName(row.name, ' (' + i + ')', row.isDir)
  const meta = await readDeclaration(root, parent)
  const omitted = row.connected === false && row.isDir && meta.theme
  const connect = row.connected && row.isDir && meta.theme?.enabled
  const spokes = meta.theme ? spokeNames(meta.theme).filter(value => value !== name) : []
  if (connect) spokes.splice(row.position ?? spokes.length, 0, name)
  await moveWithReferences(root, source, join(parent, name), async () => {
    if (connect || omitted || row.view !== undefined) await editDeclaration(meta, {
      ...(omitted && { theme: { omittedSpokes: [...new Set([...(omitted.omittedSpokes ?? []), name])] } }),
      ...(connect ? { theme: { spokes } } : {}),
      ...(row.view !== undefined ? { view: { ...meta.view, [name]: row.view } } : {}),
    })
  }, undefined, info, authorize)
  return [...parts, name].join('/')
}

/**
 * [设计意图] 同一批先验完整路径和门牌，再登记去向，最后逐项移动实物。
 * 多次移动无法同时提交。中断后仅列出已移动的实物，未移动者原地保留。
 * 还原遇重名改用实际新名。永久清理只认经核实的条目，绝不递归删除编号目录。
 * @param project Authorized project root.
 * @param action Omit to read only.
 * @param host Current workspace mounts when running inside the application.
 * @returns Physical entries and the exact restored path if applicable.
 */
export function projectTrash(project: string, action?: Record<string, unknown>, host: object = {}, authorize?: AuthorizeMove): Promise<{ items: ProjectTrashItem[]; added?: ProjectTrashItem[]; restored?: string | undefined }> {
  return withProjectLock(project, root => applyTrash(root, host, action, authorize))
}

// Only descend into a directory that the user explicitly selected for permanent deletion.
// A hard link outside the removed subtree keeps its identity even if it becomes the last name.
async function prepareRemoval(path: string, info: import('node:fs').BigIntStats) {
  if (info.isFile()) return rememberMultipleNames(info)
  if (!info.isDirectory()) return
  if (!sameEntry(await lstat(path, { bigint: true }), info)) throw new SelectionChanged()
  for (const name of await readdir(path)) {
    const child = join(path, name)
    await prepareRemoval(child, await lstat(child, { bigint: true }))
  }
}

async function applyTrash(root: string, host: object, action?: Record<string, unknown>, authorize?: AuthorizeMove) {
  const { raw, items } = await readTrashIndex(root)
  if (!action) return { items }
  const save = async (rows: ProjectTrashItem[]) => {
    const base = await checkedDirectory(root, trashDir, true)
    await replaceProjectText(join(base, 'index.json'), raw, JSON.stringify({ version: 1, items: rows }, null, 2) + '\n')
    return base
  }
  if (action.op === 'trashWeb') {
    const discardWeb = await prepareWebDiscard(root, action.id)
    const base = await checkedDirectory(root, trashDir, true)
    const row = await discardWeb(base, entry => save([entry, ...items]))
    return { items: [row, ...items], added: [row] }
  }
  if (action.op === 'trash') {
    const batch = await validateBatch(root, action.paths, action.fileIds, host)
    const added = batch.map(entry => entry.row)
    const all = [...added, ...items]
    const base = await save(all)
    for (const entry of batch) await discard(root, base, entry, authorize)
    return { items: all, added }
  }
  if (action.op !== 'restore' && action.op !== 'purge' && action.op !== 'empty') throw invalidEntry('Invalid trash operation')
  // [设计意图] 清空只处理人当时看到的那一组。按精确编号核对快照，再执行删除。
  // 筛选页和其他窗口可能同时变化，过期时宁可刷新重试，永不把缺省范围解释为全部。
  const ids = action.op === 'empty' ? action.ids : [action.id]
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !idPattern.test(id))) {
    throw invalidEntry('Explicit trash IDs required')
  }
  const selected = new Set(ids)
  const targets = items.filter(row => selected.has(row.id))
  if (targets.length !== ids.length) throw Object.assign(new Error('Trash selection changed'), { code: 'ENOENT' })
  // A stale last receipt cannot authorize removing any earlier selection.
  const verify = async (row: ProjectTrashItem) => {
    const dir = await checkedDirectory(root, [...trashDir, row.id])
    const source = join(root, trashPath(row))
    const info = await checkedProjectEntry(root, source, row.fileId)
    if (info.isDirectory() !== row.isDir) throw new SelectionChanged()
    if (row.isDir) await assertMovableDirectory(source, host)
    return { dir, source, info }
  }
  if (targets.length > 1) for (const row of targets) await verify(row)
  const purge = action.op === 'restore' ? undefined : await prepareSpatialPurge(root, new Set(targets.map(row => row.id)))
  let restored: string | undefined
  for (const row of targets) {
    const { dir, source, info } = await verify(row)
    if (action.op === 'restore') restored = row.web ? await restoreWeb(root, source, row) : await restore(root, source, row, items, info, authorize)
    else {
      await prepareRemoval(source, info)
      if (!sameEntry(await checkedProjectEntry(root, source, row.fileId), info)) throw new SelectionChanged()
      await rm(source, { recursive: row.isDir })
    }
    await rmdir(dir).catch(error => { if (error.code !== 'ENOTEMPTY') throw error })
  }
  await purge?.()
  const kept = items.filter(item => !selected.has(item.id))
  await save(kept)
  return { items: kept, restored }
}
