/** The sending session asks its one visible frame for the current object, synchronously. */
import { locateWorkspaceEntry } from 'noven-ledger/workspace-model'
import type { WorkspaceEntry, WorkspaceIndex, WorkspaceReference } from 'noven-ledger/workspace-model'
import {
  workspaceBoard,
  type DeskTile,
  type SpatialCapPayload,
  type LayoutData,
} from 'noven-ledger/workspace-board'
import { webReferenceKey } from 'noven-protocol'
import type { LayoutSession } from './layout-session.ts'
import type { SpatialEntityPayload } from './spatial-physics.ts'
import type { SpatialViewRef } from './spatial-bridge.ts'

interface DeskFocus {
  kind?: 'workbench' | 'doc'
  path?: string
  fileId?: string
  title: string
  unavailable?: boolean
}

export interface DeskFrame {
  readonly viewId: string
  readonly root: string
  readonly room: string
  readonly cap?: SpatialCapPayload | undefined
  readonly sticker?: DeskTile | undefined
  readonly tiles: readonly DeskTile[]
  readonly layout: LayoutData
  /** Kept inside the window. Neither the frame nor history crosses into a model request. */
  readonly surface?: {
    readonly frame: HTMLIFrameElement
    readonly scope: string
    readonly observed: Readonly<Record<string,string>> | undefined
    readonly writer: LayoutSession
    readonly saveBoard: (scope: string, before: unknown, after: unknown, observed: Readonly<Record<string, string>> | undefined) => void
    /** Available only inside the trusted author gesture, never on a model tool. */
    readonly reveal?: (room:string,cap:string,sticker:string,current:()=>boolean)=>void
    /** Rebuild an unmounted desk from the original project, with the same observed identity checks. */
    readonly refresh?: () => Promise<Pick<DeskFrame,'index'> & Pick<NonNullable<DeskFrame['surface']>,'project'> | undefined>
    /** Use the same projection as an open desk when the author is in another room. */
    readonly project?: (room: string, store: LayoutData) => Pick<import('./spatial-bridge.ts').SpatialHostPayload,
      'scopeId' | 'observed' | 'caps' | 'entitiesByCap' | 'folderPath'> & Pick<ReturnType<typeof workspaceBoard>, 'tuckedByCap'>
  }
  readonly focus?:
    | (DeskFocus | { kind: 'presented'; path: string; title: string; view: { readonly sourceId?: string } })
    | undefined
  readonly index: WorkspaceIndex<WorkspaceEntry>
}

type ReadDesk = (purpose?: 'placement') => DeskFrame | undefined
export type ObserveDesk = (read: ReadDesk, board: Document | null) => () => void

/** @returns App-owned providers. Hidden frames cannot clear or replace the active selection. */
export function createDeskSources() {
  const frames = new Map<ReadDesk, string | undefined>()
  const subscribers=new Set<()=>void>()
  let queued=false
  // A renderer may remove and reattach its reader in one effect pass.
  const publish=()=>{
    if (queued || !subscribers.size) return
    queued=true
    queueMicrotask(()=>{queued=false;for (const callback of subscribers)callback()})
  }
  return {
    subscribe(callback:()=>void){
      subscribers.add(callback)
      return ()=>{subscribers.delete(callback)}
    },
    observe(sessionId: string | undefined, read: ReadDesk, board: Document | null) {
      frames.set(read, sessionId)
      // The first paint can follow registration and precede the first keyboard gesture.
      board?.addEventListener('noven-board-changed', publish)
      publish()
      return () => {
        board?.removeEventListener('noven-board-changed', publish)
        frames.delete(read)
        publish()
      }
    },
    current(sessionId: string | undefined, root: string, purpose?: 'placement') {
      let selected: DeskFrame | undefined
      for (const [read, owner] of frames) {
        if (sessionId !== owner) continue
        const frame = read(purpose)
        if (!frame || frame.root !== root) continue
        if (selected) return
        selected = frame
      }
      return selected
    },
  }
}

export function sourcePath(item?: DeskTile) {
  if (item?.unavailable) return
  const target = item?.portalTarget?.id
  if (target?.startsWith('file-')) return target.slice(5)
  if (target?.startsWith('dir-')) return target.slice(4)
  return item?.path ?? item?.folderPath
}

// A presentation may refer to a prior version. Never adopt today's occupant of that path.
function deskFocus(showing: DeskFrame['focus']): DeskFocus | undefined {
  if (showing?.kind !== 'presented') return showing
  return {
    kind: 'doc',
    title: showing.title,
    ...(showing.view.sourceId
      ? { path: showing.path, fileId: showing.view.sourceId }
      : { unavailable: true }),
  }
}

/** Opening a manuscript supersedes any selection beneath it, even if it has no unique tile. */
export function selectedForPlacement(frame: DeskFrame): DeskTile | undefined {
  const focus = deskFocus(frame.focus)
  if (!focus) return frame.sticker
  if (!focus.path || !focus.fileId || focus.unavailable ||
      frame.index.byPath.get(focus.path)?.fileId !== focus.fileId) return
  const matches = frame.tiles.filter(tile =>
    sourcePath(tile) === focus.path && (tile.portalTarget?.fileId ?? tile.fileId) === focus.fileId)
  return matches.length === 1 ? matches[0] : undefined
}

/**
 * [设计意图] 落笔时的工作台和明确引用分别记录，一个动作永不借用另一对话的选择。
 * 编辑器优先，再看所选贴纸，最后只带当前桌名。即使在大厅也要记住发话窗口，防止同会话串窗。
 * 链接传递独立贴纸号和真实目标，失联时明确标明，不拿标题猜测文件。
 * @param frame Visible desk at the start of this draft or explicit attachment.
 * @param pin Optional explicit reference from the tree or a drag.
 * @returns A detached record containing no live editor, render or tree state.
 */
export function deskReference(frame: DeskFrame, pin?: SpatialViewRef): WorkspaceReference | undefined {
  if (pin?.root && pin.root !== frame.root) return
  const { room, index, root } = frame
  const focus = deskFocus(pin ? undefined : frame.focus)
  const item = pin ? frame.tiles.find((tile) => tile.id === pin.stickerId) : focus ? undefined : frame.sticker
  // A stale sticker must never be replaced by the new occupant of its old address.
  if (
    pin?.stickerId &&
    (!item ||
      item.unavailable ||
      pin.url !== item.url ||
      (pin.fileId && pin.fileId !== (item.portalTarget?.fileId ?? item.fileId)))
  )
    return
  const original = focus?.fileId ?? pin?.fileId ?? item?.portalTarget?.fileId ?? item?.fileId
  const requested = focus?.path ?? sourcePath(item) ?? pin?.path ?? pin?.folderPath
  const moved =
    requested && original && !item && index.byPath.get(requested)?.fileId !== original
      ? locateWorkspaceEntry(
          { path: requested, fileId: original },
          index.visible,
          pin?.folderPath ? 'folder' : 'file',
        )
      : undefined
  const path = moved?.unavailable ? undefined : (moved?.path ?? requested)
  const row = path ? index.byPath.get(path) : undefined
  const desk = frame.cap?.folderPath
  const label = pin?.label || focus?.title || item?.title || frame.cap?.label
  if (!label) return
  const roomId = room && index.byPath.get(room)?.fileId
  const deskId = desk && index.byPath.get(desk)?.fileId
  const fileId = original ?? row?.fileId
  const url = item?.url || pin?.url
  return {
    kind: pin ? 'reference' : 'selection',
    root,
    label,
    ...(!pin || item ? { room, ...(roomId && { roomId }), ...(desk && { desk }), ...(deskId && { deskId }) } : {}),
    ...(!pin ? { viewId: frame.viewId } : {}),
    ...(item?.portalTarget ? { targetId: item.portalTarget.id } : {}),
    ...(item ? { stickerId: item.id } : pin?.stickerId ? { stickerId: pin.stickerId } : {}),
    ...(fileId && { fileId }),
    ...(path ? { path, ...(row?.dir ? { folder: true } : {}) } : {}),
    ...(url && { url }),
    ...(moved?.unavailable ||
    (focus && focus.kind !== 'workbench' && !requested) ||
    focus?.unavailable ||
    item?.unavailable ||
    (path && !row) ||
    (path && original && row?.fileId !== original)
      ? { unavailable: true }
      : {}),
  }
}

/**
 * [设计意图] 拖出来后可以换桌。引用仍属于原来的贴纸，发话位置依旧是眼前的工作台。
 * 只读当前项目的已核对排版，不用拖影中的路径猜原件。落点失效时保留悬浮物。
 */
export function droppedStickerReference(frame: DeskFrame, pin: SpatialEntityPayload) {
  if (pin.root !== frame.root || !pin.scope || !pin.capId || !pin.stickerId) return
  const room = pin.scope.startsWith('dir:') ? pin.scope.slice(4) : ''
  if (!room && pin.scope !== 'ws:' + frame.root) return
  let origin = frame
  if (room !== frame.room || pin.capId !== frame.cap?.id) {
    const board = workspaceBoard(frame.index, frame.root, '', { room, store: frame.layout })
    const cap = board.caps.find((item) => item.id === pin.capId)
    if (!cap) return
    origin = { ...frame, room, cap, tiles: board.entitiesByCap[cap.id] ?? [] }
  }
  const ref = deskReference(origin, pin)
  if (!ref || ref.unavailable || ref.targetId !== pin.portalTarget?.id) return
  if (ref.url || (ref.fileId && ref.path && ref.fileId === (pin.portalTarget?.fileId ?? pin.fileId))) return ref
}

export type DisplayReference = WorkspaceReference & { readonly webKey?: string }

/** [设计意图] 历史记录指向当时的作品。目录改名可以跟随原件，改挂的网页不能只认贴纸号。
 * 历史只用于定位。不直接打开记录里的网址，也不把定位结果当作助手的操作授权。 */
export async function resolveDisplayReference(
  index: WorkspaceIndex<WorkspaceEntry>,
  store: LayoutData,
  ref: DisplayReference,
) {
  if (ref.unavailable || ref.cardId) return
  if (ref.path) {
    if (!ref.fileId) return
    const located = locateWorkspaceEntry(
      { path: ref.path, fileId: ref.fileId },
      index.visible,
      ref.folder ? 'folder' : 'file',
    )
    if (located.unavailable) return
    const item = index.byPath.get(located.path)
    if (!item || item.fileId !== ref.fileId || item.hidden) return
    return { kind: 'entry' as const, item }
  }
  const folder = (path: string, fileId?: string) => {
    if (!fileId) return
    const item = locateWorkspaceEntry({ path, fileId }, index.visible, 'folder')
    return item.unavailable ? undefined : item.path
  }
  const room = ref.room ? folder(ref.room, ref.roomId) : undefined
  const desk = ref.desk ? folder(ref.desk, ref.deskId) : undefined
  if (ref.room && (!room || index.deskOwner(room) !== room)) return
  if (ref.desk && (!desk || !room || !index.desks(room).some((row) => row.path === desk))) return
  const capId = desk ? 'dir-' + desk : 'workspace-board'
  if (ref.stickerId) {
    const board = workspaceBoard(index, ref.root, '', { room, store })
    const tile = board.entitiesByCap[capId]?.find((row) => row.id === ref.stickerId)
    if (!tile?.url || tile.unavailable || tile.portalTarget?.id !== ref.targetId) return
    if (ref.url ? tile.url !== ref.url : !ref.webKey || (await webReferenceKey(tile.url)) !== ref.webKey) return
  } else if (!desk) return
  return { kind: 'desk' as const, room: room ?? null, capId, stickerId: ref.stickerId }
}
