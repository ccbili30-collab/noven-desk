/** Mounted projects and project operations. All content comes from the file inventory. */
import { createSnapshotStore, type ObservableSnapshot } from 'noven-store'

import type { ShellT } from './locales.ts'

/** One row on the 创作库 overview — one workspace that carries a project. */
export interface ProjectRow {
  readonly id?: string
  readonly root: string
  readonly title: string
  readonly description: string | undefined
  /** The directory moved away or was removed — the pointer stays, the row degrades. */
  readonly missing: boolean
  /** Physical folder shown at selection time. Missing projects cannot be sent to system trash. */
  readonly directoryId?: string
  readonly addedAt?: string
  readonly updatedAt?: string
  /** The permanent default project — UI hides remove/rename for it (设计理念 §15). */
  readonly misc?: boolean
  /** Present only on the immediate reply to a requested repository creation. */
  readonly gitReady?: boolean
  readonly firstVersionIssue?: 'commit'|'author'
}

export function projectIssue(t: ShellT, error: unknown): string {
  if (error instanceof Error) {
    if (error.message === 'pendingEditor') return t('spatial.focus.failed')
    if (error.message === 'projectChanged') return t('me.home.projectChanged')
    if (error.message === 'nameTaken') return t('me.home.nameTaken')
    if (error.message === 'engineeringBusy') return t('me.home.engineeringBusy')
    if (error.message === 'containsProjects') return t('me.home.containsProjects')
  }
  return t('me.home.changeFailed')
}

export async function projectOp(
  op:
    | { op: 'create'; title?: string; description?: string; git?: boolean; parent?: string }
    | { op: 'trash'; root: string; directoryId: string }
    | { op: 'register'; root: string; directoryId?: string; title?: string }
    | { op: 'unregister'; root: string }
    | { op: 'rename'; root: string; title: string },
): Promise<ProjectRow | undefined> {
  const response = await fetch('api/noven-projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(op),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(text || `project op failed (${response.status})`)
  return (JSON.parse(text) as { row?: ProjectRow }).row
}

/**
 * The 创作库 root grid: every registered project root, resolved server-side —
 * empty and session-less projects are rows like any other; a moved-away
 * directory flags `missing` instead of vanishing.
 */
export function projectsCatalog(): ObservableSnapshot<readonly ProjectRow[]> & {
  readonly refresh: (force?: boolean) => void
  readonly failed: ObservableSnapshot<boolean>
  readonly parent: ObservableSnapshot<string>
  readonly include: (row: ProjectRow) => void
} {
  const failed = createSnapshotStore(false)
  const parent = createSnapshotStore('')
  let snapshot: readonly ProjectRow[] = []
  const listeners = new Set<() => void>()
  let started = false
  let inFlight = false
  let queued = false
  let lastFetchedAt = 0
  // A folder replacement needs to invalidate old selections even if the title is unchanged.
  const sameRows = (a: readonly ProjectRow[], b: readonly ProjectRow[]): boolean =>
    a.length === b.length && JSON.stringify(a) === JSON.stringify(b)
  const publish = (rows: readonly ProjectRow[]): void => {
    if (sameRows(rows, snapshot)) return
    snapshot = rows
    for (const listener of listeners) listener()
  }
  // 列表刷新期间若又有挂载变更，完成后再读取最后一次状态。
  const compute = async (force = false): Promise<void> => {
    if (!force && lastFetchedAt > 0 && Date.now() - lastFetchedAt < 5_000) return
    if (inFlight) { queued = true; return }
    inFlight = true
    try {
      for (;;) {
        queued = false
        const data = await fetch('api/noven-projects')
          .then(async response => response.ok ? await response.json() as { projects: readonly ProjectRow[]; parent?:string } : undefined)
          .catch(() => undefined)
        // An invalid response is not an empty registry. Keep the last known
        // rows, and honor a mount or reconnect that raced this request.
        if (Array.isArray(data?.projects) && data.projects.length > 0
          && data.projects.every(row => typeof row?.root === 'string' && typeof row.title === 'string')) {
          lastFetchedAt = Date.now()
          if (!queued) {
            parent.set(typeof data.parent==='string'?data.parent:'')
            publish(data.projects)
          }
          failed.set(false)
        } else {
          lastFetchedAt = 0
          failed.set(true)
        }
        if (!queued) return
      }
    } finally {
      inFlight = false
    }
  }
  // 只在挂载清单变化或切回前台时核对可用性。
  let active = false
  const onVisible = (): void => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') void compute()
  }
  return {
    failed, parent,
    include: row => {
      const i = snapshot.findIndex(item => item.root === row.root)
      publish(i < 0 ? [...snapshot, row] : snapshot.map((item, at) => at === i ? row : item))
    },
    getSnapshot: () => snapshot,
    refresh: (force = true) => { void compute(force) },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      if (!started) { started = true; void compute(true) }
      if (!active) {
        active = true
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && active) {
          active = false
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
        }
      }
    },
  }
}
