/**
 * The tree, room settings and soundtrack all follow the same visible canvas.
 * Project identity is checked before exposing a conversation's last location.
 */
import { useSyncExternalStore } from 'react'
import type { SpatialViewMode } from 'noven-ledger/workspace-board'

export interface SpatialNavSnapshot {
  readonly scopeId: string
  readonly viewMode: SpatialViewMode
  readonly activeCapId: string
  readonly activeKey: string | null
  /** Original path → identity. A pick is a visual cue, never a tree selection or a page change. */
  readonly linked?: ReadonlyMap<string, string>
  readonly pickedPath?: string
  readonly layout?: Readonly<Record<string, unknown>>
  readonly drawer?: string
  readonly room?: string
  readonly roomId?: string
  readonly file?: string
  readonly fileId?: string
}

export interface CanvasLocation extends SpatialNavSnapshot { readonly root: string }
const active = new Map<string, CanvasLocation>()
const linked = new Map<string, string>()
const listeners = new Set<() => void>()

export const spatialNavState = {
  get(root: string | undefined, session?: string): CanvasLocation | null {
    if (!root || (session && linked.get(session) !== root)) return null
    return active.get(root) ?? null
  },
  set(root: string | undefined, session: string | undefined, next: SpatialNavSnapshot) {
    if (!root) return
    const prior = active.get(root)
    if (session) linked.set(session, root)
    const view = { ...next, root }
    if (prior && Object.keys(prior).length === Object.keys(view).length
      && (Object.keys(view) as (keyof CanvasLocation)[]).every(key => prior[key] === view[key])) return
    active.set(root, view)
    for (const fn of listeners) fn()
  },
  clear(root: string | undefined, session?: string) {
    if (session && linked.get(session) === root) linked.delete(session)
    if (!root || !active.delete(root)) return
    for (const fn of listeners) fn()
  },
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  },
}

/** @returns Location visible in the selected conversation. */
export function useCanvasLocation(session?: string | { readonly root: string }) {
  return useSyncExternalStore(spatialNavState.subscribe, () => session ? active.get(typeof session === 'string' ? linked.get(session) ?? '' : session.root) : undefined)
}
