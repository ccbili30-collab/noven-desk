import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { WorkspaceIndex, WorkspaceEntry, WorkspaceFile } from 'noven-ledger/workspace-model'

type Selection = Record<string, WorkspaceFile>

/** [设计意图] 连选以眼前的行序为准。隐藏、折叠或更换过的原件不能
 * 借下一次拖动跟着进废纸篓。锚点也要核对身份，不能只凭同名路径。
 * 只在按住换挡键点选时读取已经排好的行，平时不重新遍历目录。 */
export function useTreeSelection(index: WorkspaceIndex<WorkspaceEntry>) {
  const [selected, setSelected] = useState<Selection>({})
  const anchor = useRef<WorkspaceFile>()
  function clearSelect() {
    anchor.current = undefined
    setSelected((current) => (Object.keys(current).length ? {} : current))
  }
  function prune(keep: (item: WorkspaceFile) => boolean) {
    if (anchor.current && !keep(anchor.current)) anchor.current = undefined
    setSelected((current) => {
      const rows = Object.entries(current)
      const retained = rows.filter(([, item]) => keep(item))
      return retained.length === rows.length ? current : Object.fromEntries(retained)
    })
  }
  useLayoutEffect(() => {
    prune((item) => {
      const row = index.byPath.get(item.path)
      return !!row && !row.hidden && !!item.fileId && item.fileId === row.fileId
    })
  }, [index])
  function collapse(folder: string) {
    prune(({ path }) => !path.startsWith(folder + '/'))
  }
  function choose(event: MouseEvent, entry: WorkspaceEntry) {
    const { path, fileId } = entry
    const additive = event.metaKey || event.ctrlKey
    const start = anchor.current
    if (!event.shiftKey || !start) anchor.current = fileId ? { path, fileId } : undefined
    if (!additive && !event.shiftKey) {
      setSelected((current) => (Object.keys(current).length ? {} : current))
      return false
    }
    event.preventDefault()
    if (!fileId) return true
    if (event.shiftKey) {
      const rows = event.currentTarget
        .closest('.nv-stree-trunk')
        ?.querySelectorAll<HTMLElement>('[data-entry-path]')
      const paths = Array.from(rows ?? [], (row) => row.dataset.entryPath!)
      const first = start ? paths.indexOf(start.path) : -1
      const last = paths.indexOf(path)
      const range = first < 0 || last < 0 ? [path] : paths.slice(Math.min(first, last), Math.max(first, last) + 1)
      const entries = range.flatMap((name) => {
        const row = index.byPath.get(name)
        return row?.fileId && !row.hidden ? [[name, { path: name, fileId: row.fileId }] as const] : []
      })
      setSelected((current) => ({ ...(additive && current), ...Object.fromEntries(entries) }))
    } else {
      setSelected((current) => {
        if (!Object.hasOwn(current, path)) return { ...current, [path]: { path, fileId } }
        const next = { ...current }
        delete next[path]
        return next
      })
    }
    return true
  }
  return { selected, clearSelect, choose, collapse }
}
