/**
 * [设计意图] 外观由项目共用。每个订阅者按已挂载项目或当前会话和正在看的原件取值，旧请求不能覆盖
 * 更新的回执。写入后同时刷新其他已打开的视图。切换房间只读目标设置，不写作品。
 */
import { useMemo, useSyncExternalStore } from 'react'
import { documentQuery, type DocumentOwner } from 'noven-ledger/document-client'
import type { AssetMetrics, SceneView } from '../appearance/model.ts'

interface SceneSource {
  readonly session: DocumentOwner
  readonly path: string | undefined
  readonly id: string | undefined
  readonly listeners: Set<() => void>
  view?: SceneView
  request?: AbortController
}
const sources = new Map<string, SceneSource>()

function sameOwner(a: DocumentOwner, b: DocumentOwner) {
  return a === b || (typeof a !== 'string' && typeof b !== 'string' && a.root === b.root && a.sessionId === b.sessionId)
}

function sourceFor(session: DocumentOwner, path?: string, id?: string) {
  const key = JSON.stringify([session, path, id])
  const current = sources.get(key)
  if (current) return current
  const source: SceneSource = { session, path, id, listeners: new Set() }
  sources.set(key, source)
  return source
}

function accept(source: SceneSource, view: SceneView) {
  if (source.view?.workspaceRoot === view.workspaceRoot && (source.view?.revision ?? -1) > view.revision) return
  if (source.id && source.id !== view.objectId) return
  source.view = view
  for (const listener of source.listeners) listener()
}

/** Publish the real measurement to settings already open on this revision. */
export function acceptMetrics(session: DocumentOwner, path: string, revision: number, metrics: AssetMetrics) {
  for (const source of sources.values()) {
    const view = source.view
    if (!sameOwner(source.session, session) || !view || view.revision !== revision || view.metrics[path]) continue
    accept(source, { ...view, metrics: { ...view.metrics, [path]: metrics } })
  }
}

async function reload(source: SceneSource) {
  source.request?.abort()
  const controller = new AbortController()
  source.request = controller
  const leaving = () => controller.abort()
  globalThis.addEventListener?.('pagehide', leaving, { once: true })
  try {
    const query = documentQuery(source.session)
    if (source.path) query.set('file', source.path)
    const response = await fetch('api/noven-appearance?' + query, { signal: controller.signal })
    if (!response.ok) throw new Error('appearance ' + response.status)
    const view: SceneView = await response.json()
    if (source.request === controller) accept(source, view)
  } catch (error) {
    if (!controller.signal.aborted) console.warn('noven-shell: scene refresh failed', error)
  } finally {
    globalThis.removeEventListener?.('pagehide', leaving)
    if (source.request === controller) delete source.request
  }
}

/** Refresh subscribed locations after a project mutation, including an agent's change. */
export function refreshAppearance(session: DocumentOwner) {
  for (const source of sources.values()) {
    if (sameOwner(source.session, session) && source.listeners.size) void reload(source)
  }
}

/** @returns One resolved scene shared by playback, the rendered owner and the settings panel. */
export function useAppearance(session?: DocumentOwner, path?: string, id?: string) {
  const source = useMemo(() => session ? sourceFor(session, path, id) : undefined, [session, path, id])
  const subscribe = useMemo(() => (listener: () => void) => {
    if (!source) return () => {}
    const key = JSON.stringify([source.session, source.path, source.id])
    sources.set(key, source)
    source.listeners.add(listener)
    if (source.listeners.size === 1) void reload(source)
    return () => {
      source.listeners.delete(listener)
      if (source.listeners.size || sources.get(key) !== source) return
      source.request?.abort()
      sources.delete(key)
    }
  }, [source])
  return useSyncExternalStore(subscribe, () => source?.view, () => source?.view)
}

/** @returns The latest received revision for a mounted owner's next edit. */
export function currentAppearance(session: DocumentOwner, path?: string, id?: string) {
  return sources.get(JSON.stringify([session, path, id]))?.view
}

/** @returns The committed scene. A conflict refreshes the editor instead of repeating the write. */
export async function updateAppearance(session: DocumentOwner, body: Record<string, unknown>, file?: string, objectId?: string) {
  const expectedRevision = currentAppearance(session, file, objectId)?.revision
  const response = await fetch('api/noven-appearance?' + documentQuery(session), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expectedRevision, ...body, file, objectId }),
  })
  if (!response.ok) {
    refreshAppearance(session)
    throw new Error('appearance ' + response.status)
  }
  const view: SceneView = await response.json()
  for (const source of sources.values()) {
    if (sameOwner(source.session, session) && source.path === file && source.id === objectId) {
      source.request?.abort()
      delete source.request
      accept(source, view)
    } else if (source.listeners.size && (sameOwner(source.session, session) || source.view?.workspaceRoot === view.workspaceRoot)) {
      void reload(source)
    }
  }
  return view
}
