/** Relocate only schema-owned path fields, never prose, titles or arbitrary URLs. */
import { allocateStickerCopies } from './spatial-copy.ts'
import { relative, sep } from 'node:path'
import type { BigIntStats } from 'node:fs'
import { checkedProjectEntry, preserveWorkIdentity, SelectionChanged, workIdentity } from './document-identity.ts'
import { type AuthorizeMove, occupiedEntry, moveProjectEntry, physicalFileId, sameEntry } from './project-files.ts'
import type { ProjectChange } from './project-mutations.ts'
import { staleLinks } from './link-targets.ts'
import { carryPlacement, type DeskDrop, receivePlacement, takePlacement } from './spatial-placement.ts'
import { bindLayout } from './layout-owners.ts'
import { readSpatialLayoutSnapshot, replaceSpatialLayoutText, writeLayoutFile, writeSpatialLayoutJsonAtomic } from './spatial-layout.ts'

export type { DeskDrop } from './spatial-placement.ts'

export { moveSpatialReferences } from './layout-paths.ts'
import { moveSpatialReferences, omitReservations } from './layout-paths.ts'

async function prepareSpatialMove(root: string, source: string, destination: string, drop?: DeskDrop) {
  const state = await readSpatialLayoutSnapshot(root)
  const { store, raw } = state
  const before = JSON.stringify(store)
  const from = relative(root, source).split(sep).join('/')
  const to = relative(root, destination).split(sep).join('/')
  if (raw !== null) moveSpatialReferences(store, from, to, await staleLinks(root, store, from))
  if (raw !== null || drop) await carryPlacement(root, store, from, to, drop)
  return before === JSON.stringify(store) ? undefined : layoutChange(root, state)
}

/**
 * Prepare to detach references to the selected discarded objects.
 * @param root Project under the same queue as the physical removals.
 * @param ids Verified trash entries. External portals retain their explicit missing target.
 * @returns A single conditional layout update to run when removal succeeds.
 */
export async function prepareSpatialPurge(root: string, ids: Set<string>): Promise<() => Promise<void>> {
  const { store, raw } = await readSpatialLayoutSnapshot(root)
  const before = JSON.stringify(store)
  omitReservations(store, ids)
  return async () => {
    if (before !== JSON.stringify(store)) await writeSpatialLayoutJsonAtomic(root, store, raw)
  }
}

/**
 * Move the actual object together with its references and parent declaration.
 * @param root Serialized project.
 * @param from Checked source.
 * @param to Checked destination.
 * @param drop Optional landing of a desk on another board.
 * @param selected The actual object already observed during this move's preflight.
 * @param updateParent Last conditional write. A failure restores the object and its previous references.
 */
export async function moveWithReferences(root: string, from: string, to: string, updateParent: () => Promise<void>, drop?: DeskDrop, selected?: BigIntStats, authorize?: AuthorizeMove): Promise<void> {
  const original = selected ?? await checkedProjectEntry(root, from)
  const refs = await prepareSpatialMove(root, from, to, drop)
  await moveProjectEntry(from, to, original, authorize)
  try {
    const landed = await checkedProjectEntry(root, to)
    if (!sameEntry(landed, original)) throw new SelectionChanged()
    // A file with several names has a distinct local identity for each name.
    // Carry this selection only after the filesystem confirms the move.
    if (original.isFile() || !original.ino) {
      const before = await physicalFileId(root, from, original)
      const after = await physicalFileId(root, to, landed)
      if (before !== after) await preserveWorkIdentity(after, (await workIdentity(before)).id)
    }
    await refs?.commit()
    if (!sameEntry(await checkedProjectEntry(root, to), original)) throw new SelectionChanged()
    await updateParent()
  } catch (error) {
    try { await refs?.undo() } finally { await moveProjectEntry(to, from, original) }
    throw error
  }
}

function layoutChange(
  root: string, state: Awaited<ReturnType<typeof readSpatialLayoutSnapshot>>, write = writeSpatialLayoutJsonAtomic,
) {
  let written: string | undefined
  return {
    async commit() { written = await write(root, state.store, state.raw) },
    async undo() {
      if (written !== undefined) await replaceSpatialLayoutText(root, written, state.raw)
    },
  }
}

/**
 * [设计意图] 复制一间房要带上原有布置，包括没有连线的桌面。复用搬家时对
 * 子树和相对路径的判定，仅在副本上给网页、链接和原件分配独立身份。
 * 发布前按暂存副本核实身份，按最终地址写排版。交付失败只能撤销自己的排版。
 * @param root Project in which the copy is made.
 * @param source Original absolute address.
 * @param destination Actual vacant address, including the chosen suffix.
 * @param staged Private complete copy on the destination volume.
 * @returns Conditional write of the copied presentation.
 */
export async function prepareSpatialCopy(root: string, source: string, destination: string, staged: string): Promise<ProjectChange | undefined> {
  const state = await readSpatialLayoutSnapshot(root)
  if (!state.raw) return
  const origin = relative(root, source).split(sep).join('/')
  const target = relative(root, destination).split(sep).join('/')
  const fragment = takePlacement(structuredClone(state.store), origin, root)
  if (!Object.keys(fragment).length) return
  omitReservations(fragment, 'copy')
  const stale = await staleLinks(root, fragment, origin)
  await allocateStickerCopies(fragment, origin, root, staged, stale)
  moveSpatialReferences(fragment, origin, target, stale)
  receivePlacement(state.store, root, fragment)
  // Detached originals arrive at the hall first, as in a cross-project transfer.
  await carryPlacement(root, state.store, undefined, target)
  const store = await bindLayout(root, state.store, { target, staged })
  return layoutChange(root, { ...state, store }, writeLayoutFile)
}

/**
 * Bind a new board to the staged originals, as for a directory copy. Never cover a prior board.
 * @param root Owning project, locked by the caller.
 * @param target Validated project-relative destination.
 * @param staged Unpublished room containing the final originals.
 * @param board Only the positions calculated by the checked directory operation.
 * @returns A reversible layout write for the final publication step.
 */
export async function prepareRoomLayout(root: string, target: string, staged: string, board: Record<string, unknown>): Promise<ProjectChange> {
  const state = await readSpatialLayoutSnapshot(root)
  const key = 'noven.sp3:dir:' + target
  if (Object.hasOwn(state.store, key)) throw occupiedEntry()
  state.store[key] = board
  const store = await bindLayout(root, state.store, { target, staged })
  return layoutChange(root, { ...state, store }, writeLayoutFile)
}
