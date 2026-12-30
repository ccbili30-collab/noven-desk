import { useEffect, useState, useSyncExternalStore } from 'react'
import type { LinkedChat, ProjectInbox } from 'noven-protocol'
import type { Desk } from '../desk.ts'
import { request } from './api.ts'
import { saved, stash } from './memory.ts'

export type Address = { kind: 'local' | 'linked'; id: string }
interface InboxState extends ProjectInbox {
  scope: string
  active: Address
  notice: string
}

function lastAddress(key: string, links: LinkedChat[]): Address {
  const last = saved(key)
  if (last.startsWith('local:')) return { kind: 'local', id: last.slice(6) }
  const same = links.find((r) => 'linked:' + r.id === last)
  const chat = same ?? (!last && links.length === 1 ? links[0] : undefined)
  return chat ? { kind: 'linked', id: chat.id } : { kind: 'local', id: '' }
}

/** No executor or linked app is started by this read. The same project address controls
 * the room's reference menus, the sidebar badge and the active conversation. */
export function useInbox(desk: Desk, root: string | undefined, scope: string | undefined) {
  const revision = useSyncExternalStore(desk.inboxRevision.subscribe, desk.inboxRevision.getSnapshot)
  const [state, set] = useState<InboxState>()
  const key = scope + '.address'
  useEffect(() => {
    if (!scope || !root) return
    const controller = new AbortController()
    request<ProjectInbox>('inbox', { root }, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return
        set({ scope, ...value, notice: '', active: lastAddress(key, value.links) })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        set((old) =>
          old?.scope === scope
            ? { ...old, notice: error.message }
            : { scope, active: { kind: 'local', id: '' }, links: [], tasks: [], notice: error.message },
        )
      })
    return () => controller.abort()
  }, [scope, root, key, revision])
  if (!scope || state?.scope !== scope) return
  function select(address: Address) {
    stash(key, address.kind + ':' + address.id)
    set((old) => (old && old.scope === scope ? { ...old, active: address } : old))
  }
  function update(links: LinkedChat[]) {
    if (state?.active.kind === 'linked' && !links.some((link) => link.id === state.active.id)) stash(key, 'local:')
    set((old) => (old && old.scope === scope ? { ...old, links, active: lastAddress(key, links) } : old))
  }
  const current = state.active
  const linked = current.kind === 'linked' && state.links.find((link) => link.id === current.id)
  return { ...state, linked, select, update }
}
export type Inbox = NonNullable<ReturnType<typeof useInbox>>
