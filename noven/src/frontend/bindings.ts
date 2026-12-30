import { useSyncExternalStore } from 'react'
import type { ObservableSnapshot, SnapshotSelectorHook } from 'noven-store'
import type { CanvasInjected } from './canvas.tsx'
import type { Desk } from './desk.ts'
import type { ViewProps } from './interface.ts'

/** Bind the same observable as the editor, without copying its state into a second store. */
export function selector<T>(source: ObservableSnapshot<T>): SnapshotSelectorHook<T> {
  return function useSnapshot(select) {
    return select(useSyncExternalStore(source.subscribe, source.getSnapshot))
  }
}

/** Each window binds its own project, file inventory, drafts and workbench preferences once. */
export function canvasProps(desk: Desk): ViewProps<CanvasInjected> {
  const { hooks, keyedHooks, ...actions } = desk.canvas
  return {
    ...actions,
    useProject: selector(hooks.project),
    useConversation: selector(hooks.conversation),
    useDocs: selector(hooks.docs),
    useTree: selector(hooks.tree),
    useWorkbench: selector(hooks.workbench),
    useEdits(key) {
      const source = keyedHooks.edits(key)
      return useSyncExternalStore(source.subscribe, source.getSnapshot)
    },
    useImportPack(key) {
      const source = keyedHooks.importPack(key)
      return useSyncExternalStore(source.subscribe, source.getSnapshot)
    },
  }
}
