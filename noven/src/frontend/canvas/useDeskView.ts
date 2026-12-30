import { initialDesk } from 'noven-ledger/workspace-board'
import { locateWorkspaceEntry, workspaceIndex } from 'noven-ledger/workspace-model'
/** Current canvas navigation and selection, independent of saved project defaults. */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { deskSelection } from './desk-selection.ts'
import { sourcePath } from './desk-context.ts'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import { spatialNavState, type SpatialActionMessage, type SpatialHostPayload } from './spatial-bridge.ts'

type Report = Extract<SpatialActionMessage, { kind: 'view' }>
type Selection = Report & { root: string | undefined; scope: string }
type Command = { type: string; capId?: unknown; [key: string]: unknown }

/**
 * @returns A visible folder or theme, or the hall while waiting for the new directory listing.
 * A room can become unavailable while open. Do not auto-enter a future namesake.
 */
export function useRoomPath(tree?: WorkspaceSnapshot) {
  const [requested, select] = useState<{ path: string; id: string | undefined; waitingFor?: WorkspaceSnapshot }>()
  const index = workspaceIndex(tree)
  const selected = requested && locateWorkspaceEntry({
    path: requested.path, ...(requested.id && { fileId: requested.id }),
  }, index.visible, 'folder')
  const actual = selected && !selected.unavailable ? index.byPath.get(selected.path) : undefined
  const room = actual?.dir ? actual.path : null
  const setRoom = useCallback((path: string | null) => {
    // Promote/create can deliver the intention before the corresponding directory listing arrives.
    select(path ? { path, id: index.byPath.get(path)?.fileId, ...(!index.byPath.get(path)?.dir && tree && { waitingFor: tree }) } : undefined)
  }, [index, tree])
  useEffect(() => {
    if (!tree || !requested) return
    if (room && (requested.waitingFor || requested.path !== room || requested.id !== actual?.fileId)) {
      select({ path: room, id: actual?.fileId })
    } else if (!room && requested.waitingFor !== tree && !tree.failed && !tree.preview && !tree.issues?.length) {
      select(undefined)
    }
  }, [actual, requested, room, tree])
  return [room, setRoom] as const
}

/**
 * [设计意图] 人在哪张桌上就操作哪张桌。本机按会话、房间记住工作台原件。单纯切换不写项目。
 * 每次切换在画布里即时记住，随后才通知树和指令。即使通知在退出时丢失也能恢复。
 * 新建目录要等清单刷新才可选中。只保留最新一次显式导航，跨项目或离开该房间后作废。
 * @returns The live desk, a selection receiver and commands bound to a specific room.
 */
export function useDeskView(session: string | undefined, frame: RefObject<HTMLIFrameElement>, ready: boolean, payload: SpatialHostPayload,
  setRoom: (path: string | null) => void, tree: WorkspaceSnapshot | undefined, remember: boolean, layout: Readonly<Record<string, unknown>>, focus?: string,
  visit?: { capId: string | undefined }) {
  const [selection, setSelection] = useState<Selection>()
  const [openDrawer, setDrawer] = useState<{ scope: string; path: string; fileId: string }>()
  const { projectRoot: root, scopeId: scope, caps, viewMode, folderPath } = payload
  const files = workspaceIndex(tree).byPath
  const drawer = openDrawer?.scope === scope ? openDrawer : undefined
  if (openDrawer && (!drawer || files.get(drawer.path)?.fileId !== drawer.fileId)) setDrawer(undefined)
  const roomId = viewMode === 'theme-room' && folderPath ? files.get(folderPath)?.fileId : undefined
  const key = !visit && remember && roomId ? JSON.stringify(session ? [payload.projectRoot, roomId, session] : [payload.projectRoot, roomId]) : undefined
  const last = useMemo(() => key ? deskSelection.saved(key) : undefined, [key])
  const { cap: active, sticker } = selection?.root === root && selection?.scope === scope
    ? deskSelection.resolve(selection, caps, payload.entitiesByCap) : {}
  if (!visit && selection && !active) setSelection(undefined)
  const pending = useRef<{ root: string | undefined; scope: string; msg: Command } | null>(null)
  // A requested tab must be visible in the very first frame, including when memory is off.
  const next = pending.current
  const requested = next && next.root === root && next.scope === scope ? caps.find(c => c.id === next.msg.capId) : undefined
  const cap = visit ? caps.find(c => c.id === visit.capId) ?? initialDesk(caps, folderPath ? files.get(folderPath) : undefined)
    : requested ?? active ?? (last ? caps.find(c => c.folderPath && files.get(c.folderPath)?.fileId === last)
    : remember ? caps.find(c => c.id === payload.activeCap) : undefined) ?? initialDesk(caps, folderPath ? files.get(folderPath) : undefined)
  const snapshot = useRef(payload)
  snapshot.current = !cap || payload.activeCap === cap.id ? payload : { ...payload, activeCap: cap.id }
  const deliver = useCallback((target: string, msg: Command): boolean => {
    const live = snapshot.current
    const win = frame.current?.contentWindow
    if (!ready || !win || target !== live.scopeId || live.projectRoot !== root) return false
    if (msg.capId && !live.caps.some(item => item.id === msg.capId)) return false
    win.postMessage({ ...msg, scope: target, projectRoot: root }, window.location.origin)
    return true
  }, [frame, ready, root])
  const navigate = useCallback((room: string | null, msg: Command) => {
    const target = room ? 'dir:' + room : 'ws:' + (root ?? 'default')
    pending.current = deliver(target, msg) ? null : { root, scope: target, msg }
    if (target !== snapshot.current.scopeId && snapshot.current.projectRoot === root) setRoom(room)
  }, [deliver, root, setRoom])
  const afterSync = useCallback(() => {
    const next = pending.current
    if (!next) return
    if (next.root !== root || next.scope !== snapshot.current.scopeId || deliver(next.scope, next.msg)) pending.current = null
  }, [deliver, root])
  const receive = useCallback((view: Report) => {
    if (visit) return
    const { cap: item, sticker: tile } = deskSelection.resolve(view, caps, snapshot.current.entitiesByCap)
    if (!item || (view.stickerId && !tile)) return
    setSelection({ ...view, root, scope })
  }, [caps, root, scope, visit])
  const linked = useMemo(() => {
    const ids = new Map<string, string>()
    // A tab belongs to a room. An ordinary folder's only desk represents the folder itself.
    if (viewMode === 'theme-room') for (const desk of caps) {
      if (!desk.tail && desk.folderPath && desk.fileId) ids.set(desk.folderPath, desk.fileId)
    }
    for (const items of Object.values(payload.entitiesByCap)) {
      for (const item of items) {
        const path = sourcePath(item)
        const id = item.portalTarget?.fileId ?? item.fileId
        if (path && id) ids.set(path, id)
      }
    }
    return ids
  }, [caps, payload.entitiesByCap, viewMode])
  useEffect(() => {
    if (visit || !root || !ready || !frame.current?.getClientRects().length) return
    const folder = drawer?.path ?? cap?.folderPath ?? folderPath
    const activeKey = focus ? 'file:' + focus : folder ? 'dir:' + folder : 'project-home'
    const fileId = focus && files.get(focus)?.fileId
    const pickedPath = !focus && !drawer && sourcePath(sticker)
    spatialNavState.set(root, session, {
      layout, linked, ...(pickedPath && { pickedPath }), ...(drawer && { drawer: drawer.path }),
      scopeId: scope, viewMode: viewMode ?? 'project-home', activeCapId: cap?.id ?? '', activeKey,
      ...(roomId && folderPath && { room: folderPath, roomId }), ...(focus && { file: focus }), ...(fileId && { fileId }),
    })
  }, [cap, drawer, files, focus, frame, folderPath, layout, linked, ready, roomId, root, session, scope, sticker, viewMode, visit])
  useEffect(() => () => spatialNavState.clear(root, session), [root, session])
  return { snapshot, navigate, afterSync, receive, sticker, cap, deskKey: key, setDrawer }
}
