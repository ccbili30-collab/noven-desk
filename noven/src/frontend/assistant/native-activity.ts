import { createSnapshotStore } from 'noven-store'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import { activeOperation, settledOperation } from '../../spatial-activity.ts'
import { EMPTY_AI_EDITS } from '../ai-edits.ts'

/**
 * [设计意图] 原生执行记录和工作室复用同一个贴纸反馈出口。
 * 首次载入的历史可对照但不重演，换项目或换会话立即清掉旧目标。
 */
export function nativeActivity() {
  const current = createSnapshotStore<StudioActivity | null>(null)
  const edits = createSnapshotStore(EMPTY_AI_EDITS)
  let sequence = 0
  const acceptedEdits = new Set<string>()
  const key = (edit: StudioActivity['work']['edits'][number]) =>
    JSON.stringify([edit.id, edit.path])
  const connected = Date.now()
  function receive(next: StudioActivity | null) {
    const before = current.getSnapshot()
    current.set(next)
    if (!next) {
      acceptedEdits.clear()
      edits.set(EMPTY_AI_EDITS)
      return
    }
    const { root, session, work } = next
    const previous = before?.root === root && before.session === session ? before.work : null
    if (!previous || previous.turn !== work.turn) acceptedEdits.clear()
    const changed = work.edits.filter((edit) => {
      if (!edit.original || edit.at < connected || acceptedEdits.has(key(edit))) return false
      acceptedEdits.add(key(edit))
      return !!previous
    })
    const head = changed?.[0]
    const accepted =
      head &&
      settledOperation(
        activeOperation(head.id, 'workspace_action', { path: head.path }),
        {
          status: 'saved',
          project_root: root,
          spatial_deltas: changed.map((edit) => ({
            id: 'file-' + edit.path,
            kind: edit.changeKind,
            title: edit.path.split('/').pop()
          }))
        },
        ++sequence
      )
    edits.set({
      activeOps: EMPTY_AI_EDITS.activeOps,
      lastResult: accepted ? { ...accepted, visibleAtSource: true } : null
    })
  }
  return { receive, current, edits, connected }
}
