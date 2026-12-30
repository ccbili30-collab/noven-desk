import { spatialNavState } from './canvas/spatial-bridge.ts'
import { docScope, type DocEntry, type ProjectFocus } from './canvas.tsx'
import type { ObservableSnapshot } from 'noven-store'
import { parentDir, observedFolderLimit } from 'noven-ledger/workspace-model'

export type OpenBranches = { root: string; paths: readonly string[] }

/** Watch only the actually expanded ancestors. Closing and reopening a parent
 * leaves the user's nested fold choices intact without watching a hidden branch. */
export function visibleBranches(open: Readonly<Record<string, boolean>>) {
  const paths = Object.keys(open).filter((path) => {
    for (let part = path; part; part = parentDir(part)) if (open[part] !== true) return false
    return true
  })
  return paths.reverse()
}

/** One bounded live subscription per visible canvas. Only paths inside its own project are observed. */
export function folderEvents(
  project: ObservableSnapshot<ProjectFocus | undefined>,
  documents: ObservableSnapshot<Readonly<Record<string, DocEntry>>>,
  branches: ObservableSnapshot<OpenBranches | undefined>,
  changed: (channel?: string) => void,
) {
  let stream: EventSource | undefined
  let previous = ''
  const update = () => {
    const focus = project.getSnapshot()
    const root = focus?.root
    const query = new URLSearchParams()
    if (root) {
      query.set('root', root)
      const current = spatialNavState.get(root, focus.sessionId)
      const folders = new Set<string>()
      if (current?.room) folders.add(current.room)
      if (current?.drawer) {
        folders.add(current.drawer)
        const end = current.drawer.lastIndexOf('/')
        if (end > 0) folders.add(current.drawer.slice(0, end))
      }
      if (current?.activeCapId.startsWith('dir-')) folders.add(current.activeCapId.slice(4))
      const expanded = branches.getSnapshot()
      if (current?.file) {
        const active = parentDir(current.file)
        if (active) folders.add(active)
      }
      if (expanded?.root === root) for (const path of expanded.paths) folders.add(path)
      const prefix = docScope({ root })
      for (const key of Object.keys(documents.getSnapshot())
        .filter((k) => k.startsWith(prefix))
        .slice(-16)) {
        const name = key.slice(prefix.length)
        if (name.includes('/')) folders.add(name.slice(0, name.lastIndexOf('/')))
      }
      for (const name of folders) {
        if (query.getAll('dir').length >= observedFolderLimit) break
        if (query.toString().length + encodeURIComponent(name).length + 5 > 7500) continue
        query.append('dir', name)
      }
    }
    const url = 'api/events?' + query
    if (previous === url) return
    previous = url
    stream?.close()
    stream = new EventSource(url)
    stream.onopen = () => changed()
    stream.onmessage = (event) => changed(JSON.parse(event.data))
  }
  const unsubscribe = [
    project.subscribe(update),
    documents.subscribe(update),
    branches.subscribe(update),
    spatialNavState.subscribe(update),
  ]
  update()
  return () => {
    stream?.close()
    unsubscribe.forEach((stop) => stop())
  }
}
