/** One window remembers the current project file while the user changes conversations. */
import type { WorkspaceFile } from 'noven-ledger/workspace-model'

export const WORKBENCH_KIND = 'noven.workbench'

interface StageView {
  readonly mode: 'files' | 'exhibition'
  readonly selected: WorkspaceFile | null
  readonly pinned: boolean
}

function projectStage() {
  let view: StageView = { mode: 'files', selected: null, pinned: false }
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    patch(next: Partial<StageView>) {
      view = { ...view, ...next }
      for (const listener of listeners) listener()
    },
  }
}

/** @returns One gallery store owned by the mounted host, scoped like its document viewer. */
export function createGalleryState() {
  const projects = new Map<string, ReturnType<typeof projectStage>>()
  return (root: string) => {
    let stage = projects.get(root)
    if (!stage) projects.set(root, stage = projectStage())
    return stage
  }
}
