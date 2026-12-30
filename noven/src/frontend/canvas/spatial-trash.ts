/**
 * Real Physical Trash Mirror (`spatial-trash.ts`).
 *
 * Thin client mirror of `<projectRoot>/.noven/trash/` via `api/noven-spatial/trash`.
 * - Step 1 (`trashPaths`): physically moves files/folders into `.noven/trash/<id>/<name>`.
 * - Restore (`restore`): physically moves them back to `originPath`.
 * - Step 2 (`purge` / `empty`): physically deletes them from disk.
 *
 * Old in-place markers appear only for recovery, never in a purge request.
 * @module noven-shell/client/canvas/spatial-trash
 */

import { useSyncExternalStore } from 'react'
import type { WorkspaceFile } from 'noven-ledger/workspace-model'
import { WorkspaceActionError } from '../workspace-api.ts'
import { entityTrashEntries, type SpatialEntityPayload } from './spatial-physics.ts'

export type RealTrashItem = import('noven-ledger/workspace-model').ProjectTrashItem

type Listener = () => void
type TrashAction =
  | { readonly op: 'trash'; readonly paths: readonly string[]; readonly fileIds: readonly string[] }
  | { readonly op: 'restore' | 'purge' | 'trashWeb'; readonly id: string }
  | { readonly op: 'empty'; readonly ids: readonly string[] }

interface TrashReceipt {
  readonly ok: boolean
  readonly restored?: string
  readonly items: readonly RealTrashItem[]
  readonly added?: readonly RealTrashItem[]
}

const EMPTY: readonly RealTrashItem[] = []
const loading = { items: EMPTY, failed: false }
const failed = { items: EMPTY, failed: true }
interface TrashFeedback {
  error(label: string, error: unknown): void
  restored(root: string, name: string, path: string): void
}

class SpatialTrashStore {
  private readonly byRoot = new Map<string, typeof loading>()
  private readonly listeners = new Set<Listener>()
  private readonly mutatedListeners = new Set<(root: string) => void>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly generations = new Map<string, number>()
  private feedback?: TrashFeedback
  revision = 0

  private emit(): void {
    this.revision += 1
    for (const fn of this.listeners) fn()
  }

  private emitMutated(root: string): void {
    for (const fn of this.mutatedListeners) fn(root)
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  onMutated(fn: (root: string) => void): () => void {
    this.mutatedListeners.add(fn)
    return () => {
      this.mutatedListeners.delete(fn)
    }
  }

  setFeedback(feedback: TrashFeedback): () => void {
    this.feedback = feedback
    return () => {
      if (this.feedback === feedback) delete this.feedback
    }
  }

  snapshot(root: string | undefined) {
    return (root && this.byRoot.get(root)) || loading
  }

  getItems(root: string | undefined): readonly RealTrashItem[] {
    return this.snapshot(root).items
  }

  forgetRoot(root: string): void {
    this.generations.set(root, (this.generations.get(root) ?? 0) + 1)
    this.byRoot.delete(root)
    this.emit()
  }

  private async request(root: string, action?: TrashAction): Promise<TrashReceipt> {
    const generation = this.generations.get(root) ?? 0
    const work = (this.queues.get(root) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        const base = 'api/noven-spatial/trash'
        if ((this.generations.get(root) ?? 0) !== generation) throw new Error('Workspace was removed')
        const res = action
          ? await fetch(base, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...action, projectDir: root }),
            })
          : await fetch(`${base}?projectDir=${encodeURIComponent(root)}`, { cache: 'no-store' })
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string }
          throw new WorkspaceActionError(res.status, err.error || `Trash operation failed (${res.status})`)
        }
        const receipt = (await res.json()) as TrashReceipt
        if ((this.generations.get(root) ?? 0) !== generation) throw new Error('Workspace was removed')
        if (
          receipt?.ok !== true ||
          !Array.isArray(receipt.items) ||
          receipt.items.some(
            (row) =>
              !row ||
              typeof row.id !== 'string' ||
              !row.id ||
              typeof row.name !== 'string' ||
              typeof row.originPath !== 'string',
          )
        ) {
          throw new WorkspaceActionError(502, 'Invalid trash receipt')
        }
        this.byRoot.set(root, { items: receipt.items, failed: false })
        this.emit()
        if (action) this.emitMutated(root)
        return receipt
      })
    this.queues.set(root, work)
    try {
      return await work
    } finally {
      if (this.queues.get(root) === work) this.queues.delete(root)
    }
  }

  async refresh(root: string | undefined): Promise<void> {
    if (!root) return
    const generation = this.generations.get(root)
    try {
      await this.request(root)
    } catch {
      // A failed list cannot establish that the trash is empty or that old
      // entries still exist. Both views wait for a new verified receipt.
      if (generation !== this.generations.get(root) || this.byRoot.get(root) === failed) return
      this.byRoot.set(root, failed)
      this.emit()
    }
  }

  async trashEntries(
    root: string | undefined,
    entries: readonly WorkspaceFile[],
    label?: string,
  ): Promise<readonly RealTrashItem[]> {
    if (!root || !entries.length) return EMPTY
    const name = label || entries[0]!.path
    const fileIds: string[] = []
    for (const entry of entries) {
      if (!entry.fileId || !entry.path) {
        this.feedback?.error(name, new WorkspaceActionError(409, 'selectionChanged'))
        return EMPTY
      }
      fileIds.push(entry.fileId)
    }
    return this.discard(root, { op: 'trash', paths: entries.map((row) => row.path), fileIds }, name)
  }

  async discardEntity(entity: SpatialEntityPayload) {
    if (entity.entityKind === 'web.url' && entity.stickerId && !entity.isPortal) {
      return this.trashWeb(entity.root, entity.stickerId, entity.label)
    }
    return this.trashEntries(entity.root, entityTrashEntries(entity), entity.label)
  }

  async trashWeb(root: string, id: string, title: string): Promise<readonly RealTrashItem[]> {
    return this.discard(root, { op: 'trashWeb', id }, title)
  }

  private async discard(root: string, action: TrashAction, label: string) {
    try {
      const receipt = await this.request(root, action)
      return receipt.added ?? EMPTY
    } catch (error) {
      this.feedback?.error(label, error)
      return EMPTY
    }
  }

  async restore(root: string | undefined, id: string): Promise<boolean> {
    if (!root || !id) return false
    const target = this.getItems(root).find((x) => x.id === id)
    try {
      const { restored } = await this.request(root, { op: 'restore', id })
      if (target && !target.web && restored && target.originPath !== restored) {
        this.feedback?.restored(root, target.name, restored)
      }
      return true
    } catch (error) {
      this.feedback?.error(target?.name ?? id, error)
      return false
    }
  }

  async purge(root: string | undefined, id: string): Promise<boolean> {
    if (!root || !id) return false
    const target = this.getItems(root).find((x) => x.id === id)
    if (target?.recoverOnly) return false
    try {
      await this.request(root, { op: 'purge', id })
      return true
    } catch (error) {
      this.feedback?.error(target?.name ?? id, error)
      return false
    }
  }

  async empty(root: string | undefined, ids: readonly string[], label = 'Trash'): Promise<boolean> {
    if (!root || !Array.isArray(ids) || !ids.length) return false
    if (this.getItems(root).some((item) => item.recoverOnly && ids.includes(item.id))) return false
    try {
      await this.request(root, { op: 'empty', ids: [...ids] })
      return true
    } catch (error) {
      this.feedback?.error(label, error)
      return false
    }
  }
}

export const spatialTrash = new SpatialTrashStore()

/** Share one verified list and one failure state across the rail, tree and canvas. */
export function useTrash(root: string | undefined) {
  return useSyncExternalStore(
    (fn) => spatialTrash.subscribe(fn),
    () => spatialTrash.snapshot(root),
  )
}
