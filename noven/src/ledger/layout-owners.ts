/**
 * [设计意图] 文件路径可以被别人占用。保存排版时只为确实用到的原件记下现有身份。
 * 读取时沿用项目的文件识别规则，唯一可核实的原件才能带走布置。失联的内容仍在
 * 同一份排版里，暂用保留地址，不生成文件，不把原件、连线或用户的决定写回磁盘。
 * 旧排版没有凭据，不能倒推出历史身份。首次明确保存前保持原样。
 */
import { join, relative, sep } from 'node:path'
import { inventoryIdentities, SelectionChanged } from './document-identity.ts'
import { layoutOwnerKey as key, layoutRecord, type LayoutData } from './layout-changes.ts'
import { fileLinks } from './link-targets.ts'
import { mapLayoutPaths, unavailablePrefix as held } from './layout-paths.ts'
import { checkedDirectory, projectEntry, projectParts } from './project-files.ts'
import { workspaceInventory } from './workspace-inventory.ts'
import { layoutStorageKey, parentDir, type WorkspaceEntry } from './workspace-model.ts'
import { boardPrefix, boards, record, resolveDeskOwnership } from './desk-ownership.ts'
import { carryPlacement } from './spatial-placement.ts'

const validId = /^[a-f0-9]{64}$/u

/** @returns The original IDs to carry when rebinding this whole project on the same machine. */
export function placementOwners(store: LayoutData) {
  return Object.entries(layoutRecord(store[key])).flatMap(([path, fileId]) =>
    typeof fileId === 'string' && validId.test(fileId) && !path.startsWith('.noven/') ? [{ path, fileId }] : [])
}

interface StagedCopy {
  readonly target: string
  readonly staged: string
}

// Look up only decorated originals. Never scan unconnected project source just to save a title.
async function currentOwners(root: string, paths: readonly string[], copy?: StagedCopy) {
  const owners = new Map<string, string>()
  if (!paths.length) return owners
  const identity = await inventoryIdentities()
  const parents = new Map<string, Promise<string>>()
  const staged = copy && relative(root, copy.staged).split(sep)
  const depth = copy?.target.split('/').length ?? 0
  for (let i = 0; i < paths.length; i += 32) {
    await Promise.all(paths.slice(i, i + 32).map(async path => {
      if (!path || path.startsWith('.noven/')) return
      try {
        const parts = projectParts(path)
        // Verify normal project addresses first. Only our own private copy can
        // substitute for an address about to become visible at its final name.
        if (staged && copy && (path === copy.target || path.startsWith(copy.target + '/'))) {
          parts.splice(0, depth, ...staged)
        }
        const leaf = parts.pop()!
        const parent = parts.join('/')
        let checked = parents.get(parent)
        if (!checked) parents.set(parent, checked = checkedDirectory(root, parts))
        const file = await projectEntry(root, join(await checked, leaf))
        if (file) owners.set(path, await identity(file.physical))
      } catch (error) {
        if (!['ENOENT', 'EINVAL', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      }
    }))
  }
  return owners
}

/** @returns A stored layout with trusted address hints, never supplied by a project action. */
export async function bindLayout(root: string, layout: LayoutData, copy?: StagedCopy): Promise<LayoutData> {
  const store = structuredClone(layout)
  delete store[key]
  const paths = new Set<string>()
  mapLayoutPaths(store, path => { paths.add(path); return path })
  const owners = await currentOwners(root, [...paths], copy)
  // The first save has no prior ownership on disk. Check the visible originals
  // before recording any decoration, even when the replacement has the same text.
  for (const { path, fileId } of placementOwners(layout)) {
    if (paths.has(path) && owners.get(path) !== fileId) throw new SelectionChanged()
  }
  if (owners.size) store[key] = Object.fromEntries([...paths].filter(path => owners.has(path)).map(path => [path, owners.get(path)]))
  return store
}

// Before ordinary folders had boards, moving into one changed the original's
// address but left its layout on the former desk. Only a verified original can
// recover that position. Links and web stickers still belong wherever placed.
async function recoverFiledPlacements(root: string, store: LayoutData, verified: Set<string>) {
  if (!verified.size) return
  const filed = new Set<string>()
  const hall = layoutStorageKey(store, boardPrefix + 'ws:' + root)
  const directory = boardPrefix + 'dir:'
  for (const { key, layout } of boards(store)) {
    if (key !== hall && (!key.startsWith(directory) || key.startsWith(directory + '.noven/'))) continue
    for (const [cap, rows] of Object.entries(layout)) {
      if (!Array.isArray(rows) || cap.startsWith('dir-.noven/')) continue
      const folder = cap.startsWith('dir-') ? cap.slice(4) : ''
      if (folder && verified.has(folder) && key !== directory + folder && key !== directory + parentDir(folder))
        filed.add(folder)
      if (!folder && cap !== 'workspace-board') continue
      for (const row of rows) {
        if (!record(row) || row.isPortal || typeof row.id !== 'string') continue
        const path = /^(?:file-|dir-)(.+)$/u.exec(row.id)?.[1]
        if (!path || !verified.has(path)) continue
        const parent = parentDir(path)
        if (parent && parent !== folder) filed.add(path)
      }
    }
  }
  for (const path of filed) await carryPlacement(root, store, undefined, path)
}

/**
 * Resolve stored addresses on a private snapshot. Replacements never adopt the old decoration.
 * @param root Canonical project to search if an entry moved.
 * @param store Layout read from disk, never the writer's original bytes.
 * @param inventory A complete tree, 'full' to explicitly scan for moved originals, or 'near'/omitted to verify only saved addresses.
 */
export async function resolveLayoutOwners(root: string, store: LayoutData, inventory?: readonly WorkspaceEntry[] | 'near' | 'full') {
  const saved = placementOwners(store)
  delete store[key]
  const missing = new Map<string, string>()
  const targets = [...fileLinks(store)].filter(link => link.fileId && validId.test(link.fileId)
    && !link.ref.trashId && !link.path.startsWith('.noven/'))
  const paths = new Set([...saved, ...targets].map(row => row.path))
  const current = await currentOwners(root, [...paths])
  const verified = new Set<string>()
  for (const { path, fileId } of saved) {
    if (current.get(path) !== fileId) missing.set(path, fileId)
    else verified.add(path)
  }
  await recoverFiledPlacements(root, store, verified)
  mapLayoutPaths(store, path => {
    const id = path.startsWith(held) && path.slice(held.length, held.length + 64)
    if (id && validId.test(id)) missing.set(path, id)
    return path
  })
  // A launcher may have shortcuts without ever having a position of its own.
  // Only a vacant old address permits an independent search for the same original.
  const vacant = targets.filter(link => !current.has(link.path))
  const complete = Array.isArray(inventory) ? inventory : undefined
  if (!missing.size && !vacant.length) return resolveDeskOwnership(root, store, complete)
  const found = new Map<string, string | undefined>()
  // [设计意图] 第一眼和常规布局读取只核实已登记原件，不因失联路径隐式触发全量扫描；
  // 只有调用方已提供完整目录或显式要求 'full' 时才全库搜寻改名后的原件。
  const rows = Array.isArray(inventory) ? inventory : inventory === 'full' ? await workspaceInventory(root, { identities: true }) : undefined
  for (const row of rows ?? []) {
    if (row.fileId) found.set(row.fileId, found.has(row.fileId) ? undefined : row.path)
  }
  // An undecorated game entry can have an owned room as its nearest ancestor.
  // A link to it follows that room only if the same original is actually there.
  const resolved = (path: string) => {
    const id = missing.get(path)
    if (id) return found.get(id) ?? (path.startsWith(held) ? path : held + id + '/' + path)
    for (let parent = parentDir(path); parent; parent = parentDir(parent)) {
      const owner = missing.get(parent)
      if (!owner) continue
      const moved = found.get(owner)
      return moved ? moved + path.slice(parent.length) : path
    }
    return path
  }
  // The folder lookup follows a renamed parent, while the old row still
  // identifies which physical desk owned a file that was moved separately.
  await resolveDeskOwnership(root, store, rows, resolved)
  mapLayoutPaths(store, resolved, target => {
    if (typeof target.id !== 'string' || typeof target.fileId !== 'string' || !found.get(target.fileId)) return false
    const path = /^(?:file-|dir-)(.*)$/u.exec(target.id)?.[1]
    return !!path && found.get(target.fileId) === resolved(path)
  })
  for (const link of vacant) {
    const to = link.fileId && found.get(link.fileId)
    if (to) link.ref.id = (link.folder ? 'dir-' : 'file-') + to
  }
  // A renamed parent already carries its children. Only an original that
  // crossed into a different parent needs to change desks separately.
  let crossed = false
  for (const [address, id] of missing) {
    const to = found.get(id)
    // A reservation has an identity but no trustworthy former desk.
    const from = address.startsWith(held) ? undefined : address
    if (!to || (from && resolved(parentDir(from)) === parentDir(to))) continue
    await carryPlacement(root, store, from, to)
    crossed = true
  }
  // An ordinary folder moved into a theme is now its tab. Only the final,
  // remapped addresses can prove that relationship to the new parent.
  if (crossed) await resolveDeskOwnership(root, store, rows)
}
