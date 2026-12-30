import type { DeskIdentity } from '../../protocol/live-desk.ts'
import { type DeskView, deskAt } from '../canvas/desk-binding.ts'
import type { DeskFrame } from '../canvas/desk-context.ts'
import { relinquish } from '../canvas/physical-desk.ts'

type Owner = Pick<DeskIdentity, 'root' | 'directoryId'>
type Saved = Owner & {
  scope: string
  cap: string
  mounted?: string
  revert: (active: DeskView) => Promise<void>
}

/** Only saved placements survive a remount. Resolve the physical page again when undo is pressed. */
export function arrangementHistory(current: (owner: Owner) => DeskFrame | undefined) {
  const saved = new Set<Saved>()
  function attach(entry: Saved, view?: DeskView) {
    if (!view?.grip || !view.currentDesk || entry.mounted === view.frame.viewId ||
      entry.scope !== view.place.scope || entry.cap !== view.cap.id) return
    entry.mounted = view.frame.viewId
    const press = view.grip.history()(async () => {
      const mounted = deskAt(current(entry))
      if (!saved.has(entry) || !mounted?.currentDesk || entry.mounted !== mounted.frame.viewId ||
        entry.scope !== mounted.place.scope || entry.cap !== mounted.cap.id) throw relinquish()
      await entry.revert(mounted)
      saved.delete(entry)
    })
    view.grip.reportTools()
    return press
  }
  return {
    remember({root,directoryId}: Owner, view: DeskView, revert: Saved['revert']) {
      const entry = { root, directoryId, scope:view.place.scope, cap:view.cap.id, revert }
      const same = Array.from(saved).filter(item => item.directoryId === directoryId &&
        item.cap === entry.cap && item.scope === entry.scope)
      if (same.length >= 30) saved.delete(same[0]!)
      saved.add(entry)
      return attach(entry, deskAt(current(entry)))
    },
    restore() {
      if (!saved.size) return
      const first = Array.from(saved).find(item => current(item))
      if (!first) return
      const view = deskAt(current(first))
      for (const entry of saved) if (entry.directoryId === first.directoryId && entry.root === first.root)
        attach(entry, view)
    },
    prune(allowed: (owner: Owner) => boolean) {
      for (const entry of saved) if (!allowed(entry)) saved.delete(entry)
    }
  }
}
