import { locateWorkspaceEntry, parentDir, workspaceIndex } from 'noven-ledger/workspace-model'
import { resolveHeroMoment, skyArt } from '../art.ts'
/**
 * Spatial Stage Data Adapter & Typed Bridge Bus (`spatial-bridge.ts`).
 *
 * Pure data transformations that map live `pc/main` real project directories,
 * explicit theme rooms (`.noven.json`), and files into the spatial canvas
 * payload, plus a typed pub/sub bus connecting left-tree clicks to the canvas.
 * @module noven-shell/client/canvas/spatial-bridge
 */
import type { DocumentOwner } from 'noven-ledger/document-client'
import { workspaceBoard, stickerFace, describeTile, type DeskTile, type SpatialCapPayload, type SpatialViewMode } from 'noven-ledger/workspace-board'
export { webSources, type SpatialCapPayload, type SpatialViewMode } from 'noven-ledger/workspace-board'
import { workspaceFrameUrl, workspaceHtmlFrameUrl } from 'noven-ledger/document-client'
import { classifyWorkspaceFile } from 'noven-ledger/workspace-board'
import type { ProjectFocus } from '../canvas.tsx'
import { entryHint } from '../ui/entry-locales.ts'
import { folderCaptions } from '../ui/fileGlyph.tsx'
import type { ShellT } from '../locales.ts'
import type { RealTrashItem } from './spatial-trash.ts'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import { canHostTheme, leaf, type WorkspaceIndex, type WorkspaceEntry } from 'noven-ledger/workspace-model'

export interface SpatialViewRef {
  readonly stickerId?: string | undefined
  readonly fileId?: string | undefined
  readonly root?: string | undefined
  readonly url?: string | undefined
  readonly folderPath?: string | undefined
  readonly id: string
  readonly label: string
  readonly path?: string | undefined
  readonly coverUrl?: string
  readonly excerpt?: string
  readonly subtitle?: string
  readonly entityKind?: string
}

export interface SpatialClipboardItem {
  readonly root: string
  readonly source: string
  readonly fileId?: string | undefined
}

type ContextListener = () => void
let clipboardState: SpatialClipboardItem | null = null
const clipboardListeners = new Set<ContextListener>()

function emitClipboard(): void {
  for (const fn of clipboardListeners) fn()
}

/** Unified Spatial Clipboard shared by Canvas and Left Spatial Tree (Copy / Paste Clone / Paste Portal). */
export const spatialClipboard = {
  get(): SpatialClipboardItem | null { return clipboardState },
  copy(item: SpatialClipboardItem): void {
    clipboardState = item
    emitClipboard()
  },
  clear(): void {
    if (!clipboardState) return
    clipboardState = null
    emitClipboard()
  },
  subscribe(listener: ContextListener): () => void {
    clipboardListeners.add(listener)
    return () => { clipboardListeners.delete(listener) }
  },
}

/** Explicit source links and handoff open the original at a logical line and column. */
export type SourceTarget = { readonly id: string; readonly line: number; readonly column: number }

type OpenTarget =
  | { readonly kind: 'openReference'; readonly ref: import('./desk-context.ts').DisplayReference }
  | { readonly kind: 'drillDownFolder'; readonly folderPath: string; readonly fileId: string | undefined }
  | { readonly kind: 'openDoc'; readonly reveal?: true; readonly target?: 'desk' | SourceTarget; readonly fileId?: string; readonly path: string; readonly title?: string }

type ViewIntent = { readonly root: string; readonly sessionId?: string | undefined } & (OpenTarget
  | { readonly kind: 'pinReference'; readonly ref: SpatialViewRef }
  | { readonly kind: 'revealTrash'; readonly id:string }
  | { readonly kind: 'revealEntry'; readonly path: string; readonly keepFocus?: boolean }
  | ({ readonly kind: 'placeLink' } & SpatialClipboardItem)
  | { readonly kind: 'promoteFolderToTheme' | 'demoteFolderTheme'; readonly fileId: string | undefined; readonly folderPath: string }
  | { readonly kind: 'popToRoot' | 'closeFocus' }
)

export type SpatialBridgeEvent = ViewIntent
  | { readonly kind: 'relocated'; readonly root: string; readonly from: string; readonly to: string }

export { spatialNavState, type SpatialNavSnapshot } from './navigation.ts'
type BridgeListener = (event: SpatialBridgeEvent) => void
interface CanvasReceiver {
  root: string | undefined
  session: string | undefined
  route: (kind: SpatialBridgeEvent['kind']) => 'deliver' | 'wait' | 'blocked'
}

const listeners = new Set<BridgeListener>()
const canvasListeners = new Map<BridgeListener, CanvasReceiver>()
const pendingCanvasEvents = new Map<string, ViewIntent>()

/**
 * [设计意图] 人能在同一项目开几个对话。只有本次点选的那个会话能接走导航。
 * 画布暂时不可见或尚未核对目录时只保留最后一次导航，包括返回项目。关闭文稿则撤销尚未执行的请求。
 * 排版冻结时明确禁止的操作不排队，恢复摆放不能把人从正在写的文稿带走。
 * 真实文件改名属于整个项目，同项目的视图都要刷新。
 */
export const spatialBridge = {
  pending(root:string,session:string|undefined){
    return pendingCanvasEvents.has(JSON.stringify([root,session]))||pendingCanvasEvents.has(JSON.stringify([root,null]))
  },
  dispatch(event: SpatialBridgeEvent): boolean {
    if (!event.root) return false
    const navigating = event.kind === 'openDoc' || event.kind === 'drillDownFolder'
      || event.kind === 'openReference' || event.kind === 'popToRoot'
    const targets: BridgeListener[] = []
    let blocked = false
    for (const [listener, frame] of canvasListeners) {
      if (frame.root !== event.root || (event.kind !== 'relocated' && event.sessionId !== undefined && frame.session !== event.sessionId)) continue
      const route = frame.route(event.kind)
      if (route === 'deliver') targets.push(listener)
      if (route === 'blocked') blocked = true
    }
    const origin = event.kind === 'relocated' ? event.root : JSON.stringify([event.root, event.sessionId])
    if (navigating) {
      if (!blocked && targets.length === 0) pendingCanvasEvents.set(origin, event)
      else pendingCanvasEvents.delete(origin)
    } else if (event.kind === 'closeFocus') {
      pendingCanvasEvents.delete(origin)
    }
    for (const listener of listeners) listener(event)
    if (event.kind !== 'relocated' && targets.length !== 1) return false
    for (const listener of targets) listener(event)
    return targets.length > 0
  },
  subscribeCanvas(listener: BridgeListener, receiver: CanvasReceiver): () => void {
    canvasListeners.set(listener, receiver)
    const { root, session } = receiver
    const origin = JSON.stringify([root, session])
    const generic = JSON.stringify([root, null])
    const pending = pendingCanvasEvents.get(origin) ?? pendingCanvasEvents.get(generic)
    if (pending && pending.root === root) {
      const route = receiver.route(pending.kind)
      if (route !== 'wait') {
        pendingCanvasEvents.delete(origin)
        pendingCanvasEvents.delete(generic)
        if (route === 'deliver') listener(pending)
      }
    }
    return () => { canvasListeners.delete(listener) }
  },
  subscribe(listener: BridgeListener): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

export interface SpatialStickerPayload extends DeskTile {
  readonly frameUrl?: string
  readonly card?: true
  readonly promoteThemeLabel?: string
  readonly folderCountLabel?: string
  readonly folderEmptyHint?: string
  readonly readingLabel?: string
  readonly folderEntries?: readonly { readonly fileId?: string; readonly caption:string; readonly title: string; readonly path: string; readonly kind: string; readonly previewUrl?: string; readonly excerpt?: string; readonly isTheme?: boolean }[]
  readonly avatarUrl?: string
}

export interface SpatialUiCopy {
  readonly folder: ReturnType<typeof import('./folder-target.ts').folderLabels>
  readonly studioSearch?: boolean
  readonly search: ReturnType<typeof import('./workspace-search.ts').searchLabels>
  readonly trash: string
  readonly trashHelp: string
  readonly trashError: string
  readonly trashRetry: string
  readonly trashAll: string
  readonly trashFolders: string
  readonly trashFiles: string
  readonly trashEmpty: string
  readonly heldLink: string
  readonly missingLink: string
  readonly retargetLink: string
  readonly removeLink: string
  readonly restoreTrash: string
  readonly roomOverview: string
  readonly organizeDesk: string
  readonly undoDesk: string
  readonly projectScripts: string
  readonly projectGuide: string
  readonly editLabel: string
  readonly webPage: string
  readonly runPage: string
  readonly stopPage: string
  readonly closeFolder: string
  readonly promoteName: string
  readonly cancel: string
  readonly themeBadge: string
  readonly enterTheme: string
  readonly officialThemes: readonly { id: string; example: string; alternate: boolean; blank: boolean; title: string; desc: string; def: string; spokes: string[]; artwork: string; sample?:{name:string;col:number;row:number;w:number;h:number}[] }[]
  readonly hallBlank: string
  readonly hallBlankHint: string
  readonly hallFiles: string
}

export interface SpatialHostPayload {
  readonly defaultSkyUrl?: string
  readonly scopeId: string
  readonly viewMode?: SpatialViewMode
  readonly isEmptyHall?: boolean
  readonly skipStarter?: boolean
  readonly folderPath?: string
  readonly folderId?: string
  readonly observed?: Readonly<Record<string, string>>
  readonly canDemoteTheme?: boolean
  readonly activeCap?: string
  readonly hidden?: readonly string[]
  readonly projected?: boolean
  readonly sessionId?: string
  readonly persisted?: Readonly<Record<string, unknown>>
  readonly trash?: readonly RealTrashItem[]
  readonly trashFailed?: boolean
  readonly title: string
  readonly subtitle?: string
  readonly epigraph?: string
  readonly logoUrl?: string
  readonly skyUrl: string
  readonly breadcrumbs: readonly { readonly label: string }[]
  readonly caps: readonly SpatialCapPayload[]
  readonly entitiesByCap: Readonly<Record<string, readonly SpatialStickerPayload[]>>
  readonly catalog?: readonly { readonly path: string; readonly title: string; readonly fileId?: string; readonly dir?: true }[]
  readonly projectRoot?: string
  readonly emptyCopy?: { readonly title: string; readonly hint: string; readonly action: string }
  readonly uiCopy?: SpatialUiCopy
}

export interface DeskTools {
  readonly kind: 'tools'
  readonly expanded: boolean
  readonly undo: boolean
  readonly history: 'undo' | 'undoMove' | 'undoResize' | null
  readonly cap: string
  readonly running: number
}
export interface DeskContext {
  readonly kind: 'deskContext'
  readonly cap: string
  readonly x: number
  readonly y: number
  readonly target: 'sky' | 'avatar' | 'cell'
  readonly peek?: boolean
  readonly avatar?: boolean
  readonly demote?: boolean
  readonly paste?: boolean
  readonly cell?: {col:number;row:number}
}

export type SpatialActionMessage =
  | DeskContext
  | { readonly kind: 'requestCreation'; readonly parentId?: string; readonly initial?: string; readonly createKind?: 'doc'|'html'|'folder'|'theme'|'url'|'desk'; readonly capId: string; readonly col: number; readonly row: number }
  | DeskTools
  | { readonly kind: 'starter'; readonly capId:string; readonly id:string }
  | { readonly kind: 'searchTree' }
  | { readonly kind: 'importIntoProject'; readonly parentId?:string; readonly capId?:string }
  | { readonly kind: 'peekFolder'; readonly folderPath: string; readonly fileId: string | undefined }
  | { readonly kind: 'drillDownFolder'; readonly folderPath: string; readonly fileId: string | undefined }
  | { readonly kind: 'promoteFolderToTheme'; readonly fileId?: string; readonly folderPath: string }
  | { readonly kind: 'demoteFolderTheme'; readonly fileId?: string; readonly folderPath: string }
  | { readonly kind: 'renameFolder'; readonly fileId?: string; readonly folderPath: string; readonly name: string }
  | { readonly kind: 'createFolderCap'; readonly parentId?: string; readonly name: string }
  | { readonly kind: 'transferSticker'; readonly col?:number;readonly row?:number; readonly parentId?: string; readonly fromScope: string; readonly fromCap: string; readonly stickerId: string; readonly capId: string | null }
  | { readonly kind: 'reorderSpoke'; readonly fileId?: string; readonly capId: string; readonly before: string | null }
  | { readonly kind: 'placeOnDesk'; readonly fileId: string; readonly path: string; readonly capId: string; readonly parentId?: string; readonly col?: number; readonly row?: number }
  | { readonly kind: 'setSpoke'; readonly fileId: string; readonly folderPath: string; readonly connected: boolean }
  | { readonly kind: 'moveIntoFolder'; readonly fileId: string; readonly from: string; readonly toDir: string; readonly toDirId: string }
  | { readonly kind: 'drawer'; readonly path?: string; readonly fileId?: string }
  | { readonly kind: 'ready' }
  | ({ readonly kind: 'view' } & import('./desk-selection.ts').DeskSelection)
  | { readonly kind: 'entryMenu'; readonly fileId?: string; readonly x: number; readonly y: number; readonly capId: string; readonly id?: string }
  | { readonly kind: 'trashWeb'; readonly id: string }
  | { readonly kind: 'retargetLink'; readonly capId: string; readonly id: string }
  | { readonly kind: 'refreshCanvas' }
  | { readonly kind: 'refreshTrash' }
  | { readonly kind: 'undoBlocked' }
  | { readonly kind: 'closeFocus' }
  | { readonly kind: 'renameScope'; readonly fileId?: string; readonly title: string; readonly themePath?: string }
  | { readonly kind: 'createWebSticker'; readonly parentId?: string; readonly url: string; readonly title?: string; readonly capId: string; readonly col?: number; readonly row?: number }
  | { readonly kind: 'createRealSticker'; readonly parentId?: string; readonly title: string; readonly createKind?: 'doc' | 'html' | 'folder' | 'theme'; readonly spokes?: readonly string[]; readonly presetId?: string; readonly templateMode?: string; readonly alternate?: boolean; readonly capId?: string; readonly col?: number; readonly row?: number }
  | { readonly kind: 'editFace'; readonly id: string; readonly capId: string; readonly owner: string; readonly fileId?: string; readonly field: 'label' | 'cover' | 'illustration'; readonly value: string }
  | { readonly kind: 'persistState'; readonly observed?: Readonly<Record<string, string>>; readonly key: string; readonly value: unknown; readonly before: unknown; readonly scope: string; readonly projectRoot: string }
  | { readonly kind: 'popBreadcrumb'; readonly index: number }
  | { readonly kind: 'copyEntity'; readonly capId: string; readonly id: string }
  | {
    readonly kind: 'pasteEntity'
    readonly cell?: DeskContext['cell']
    readonly capId: string
    readonly mode: 'clone' | 'portal'
  }
  | {
    readonly kind: 'trashPath'
    readonly fileId?: string
    readonly path: string
    readonly title?: string
  }
  | {
    readonly kind: 'restoreTrash'
    readonly id: string
  }
  | {
    readonly kind: 'trashActions'
    readonly id: string
  }
  | {
    readonly kind: 'emptyTrash'
    readonly ids: readonly string[]
  }
  | {
    readonly kind: 'openFocus'
    readonly stickerId?: string
    readonly fromSearch?: true
    readonly fileId?: string
    readonly entityKind: string
    readonly path?: string
    readonly title?: string
  }

export type SpatialNodeInput =
  | { readonly kind: 'project' }
  | { readonly kind: 'folder'; readonly path: string }
  | { readonly kind: 'file'; readonly path: string; readonly title?: string }

export type ResolvedSpatialNodeAction =
  | { readonly kind: 'enterProjectHome' }
  | { readonly kind: 'enterThemeRoom'; readonly folderPath: string }
  | { readonly kind: 'selectRoomSpoke'; readonly roomFolder: string; readonly capId: string; readonly folderPath: string }
  | { readonly kind: 'openFolderDesk'; readonly roomFolder: string; readonly capId: string; readonly folderPath: string }
  | { readonly kind: 'openFile'; readonly path: string; readonly title: string; readonly roomFolder: string | null; readonly capId: string }

/**
 * [诺文空间桌面与真实目录契约 · 左树与画布唯一路由决策器]
 * 左树与画布点击同一节点时一律调用本函数，彻底杜绝两处行为分裂。
 */
export function resolveSpatialNodeAction(
  tree: WorkspaceSnapshot | undefined,
  node: SpatialNodeInput,
): ResolvedSpatialNodeAction {
  if (node.kind === 'project') return { kind: 'enterProjectHome' }
  const index = workspaceIndex(tree)
  if (node.kind === 'folder' && index.isTheme(node.path)) return { kind: 'enterThemeRoom', folderPath: node.path }
  const desk = node.kind === 'folder' ? node.path : parentDir(node.path)
  const roomFolder = index.deskOwner(desk) || null
  const capId = desk ? 'dir-' + desk : 'workspace-board'
  if (node.kind === 'folder') {
    if (roomFolder && roomFolder !== desk) return { kind: 'selectRoomSpoke', roomFolder, capId, folderPath: desk }
    return { kind: 'openFolderDesk', roomFolder: desk, capId, folderPath: desk }
  }
  return { kind: 'openFile', path: node.path, title: node.title || leaf(node.path), roomFolder, capId }
}

/** Follow the same room and tab as a deliberate click in the tree.
 * @param tree The current project's visible directory.
 * @param target Identity of the last row reached by the assistant.
 * @returns A temporary location only while the identity still matches.
 */
export function visitedDesk(tree: WorkspaceSnapshot | undefined, target?: { path: string; fileId?: string }) {
  if (!target?.fileId) return
  const row = workspaceIndex(tree).byPath.get(target.path)
  if (row?.fileId !== target.fileId) return
  const action = resolveSpatialNodeAction(tree, { kind: row.dir ? 'folder' : 'file', path: row.path })
  if (action.kind === 'enterThemeRoom') return { room: action.folderPath, capId: undefined, file: undefined }
  if (action.kind === 'enterProjectHome') return
  return { room: action.roomFolder, capId: action.capId, file: row.dir ? undefined : target }
}

function previewDetails(index: WorkspaceIndex<WorkspaceEntry>, t?: ShellT, session?: DocumentOwner, persisted?: Readonly<Record<string, unknown>>) {
  return (source: Omit<DeskTile, 'col' | 'row'>, row: WorkspaceEntry): Omit<SpatialStickerPayload, 'col' | 'row'> => {
    const hint = entryHint(row)
    const tile = hint ? { ...source, readingLabel: hint } : source
    if (!row.dir) {
      if (!session || !tile.fileKind || !['image', 'audio', 'video', 'pdf', 'html'].includes(tile.fileKind)) return tile
      const view = row.card && persisted && stickerFace(persisted, 'file-' + row.path).viewPath
      const design = view && index.byPath.get(view)
      const bound = design && design.card && design.fileId && row.fileId ? design : undefined
      const frame = bound ?? row
      let frameUrl = tile.fileKind === 'html' ? workspaceHtmlFrameUrl(session, frame.path, { fileId: frame.fileId, live: true })
        : workspaceFrameUrl(session, row.path, { fileId: row.fileId })
      if (bound && row.fileId) frameUrl += '&' + new URLSearchParams({ src: row.path, sourceId: row.fileId })
      if (row.card) frameUrl += '&revision=' + (row.mtime ?? 0) + '-' + (bound?.mtime ?? 0)
      return { ...tile, ...(row.card && { card: true as const }), frameUrl }
    }
    if (!t) return tile
    return folderDetails(tile, index, row, t, session, persisted)
  }
}

/** Resolve an explicit room decoration once for the board and the sidebar. */
export function roomArt(row: WorkspaceEntry, key: 'avatar' | 'sky', persisted?: Readonly<Record<string, unknown>>): string | undefined {
  const media = persisted?.['noven.sp3.media:dir:' + row.path]
  const value = media && typeof media === 'object' ? (media as Record<string, unknown>)[key] : undefined
  if (value === '__none__') return
  return typeof value === 'string' && value || row.theme?.[key]
}

function folderDetails(
  tile: Omit<DeskTile, 'col' | 'row'>,
  index: WorkspaceIndex<WorkspaceEntry>,
  row: WorkspaceEntry,
  t: ShellT,
  session?: DocumentOwner,
  persisted?: Readonly<Record<string, unknown>>,
): Omit<SpatialStickerPayload, 'col' | 'row'> {
  const items = index.contents(row.path)
  const theme = index.isTheme(row.path)
  const captions = folderCaptions(items)
  const entries = items.map((child,i) => {
    const kind = child.dir ? 'folder' : classifyWorkspaceFile(child.path)
    const previewUrl = kind === 'image' && session ? workspaceFrameUrl(session, child.path, { fileId: child.fileId }) : undefined
    return {
      title: child.title, caption: entryHint(child) || captions[i]!,
      ...(child.fileId && { fileId: child.fileId }),
      path: child.path,
      kind,
      ...(previewUrl && { previewUrl }),
      ...(child.excerpt ? { excerpt: child.excerpt } : {}),
      ...(child.dir && index.isTheme(child.path) ? { isTheme: true } : {}),
    }
  })
  // 只取本层可展示的图片。文件夹内的目录各有自己的画布，不逐层向下取图。
  // 这里只给出默认外观，工作台仍按原件应用作者选择的封面或清除记录。
  const preview = (item: (typeof entries)[number], i: number) =>
    !!item.previewUrl && !items[i]?.treeOnly
  const coverUrl = theme ? roomArt(row, 'sky', persisted)
    : (entries.find((item, i) => preview(item, i) && /\.(?:jpe?g|png|webp|avif)$/i.test(item.path)) ??
      entries.find(preview))?.previewUrl
  const avatarUrl = theme && roomArt(row, 'avatar', persisted)
  return {
    ...tile,
    ...(coverUrl && { coverUrl }),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(canHostTheme(leaf(row.path)) && !theme && { promoteThemeLabel: t('spatial.folder.promoteTheme') }),
    folderCountLabel: t(items.length === 1 ? 'spatial.folder.one' : 'spatial.folder.count').replace('{count}', String(items.length)),
    folderEmptyHint: t('spatial.folder.empty'),
    folderEntries: entries,
  }
}

export function buildFolderDrawerData(
  t: ShellT,
  tree: WorkspaceSnapshot | undefined,
  folderPath: string,
  session?: DocumentOwner,
  persisted?: Readonly<Record<string, unknown>>,
  fileId?: string,
): Omit<SpatialStickerPayload, 'col' | 'row'> | null {
  const index = workspaceIndex(tree)
  // 原址已被另一目录占用时，收起抽屉。只有原址空出且原件唯一时才跟随改名。
  let row = index.byPath.get(folderPath)
  if (fileId && row && row.fileId !== fileId) return null
  if (fileId && !row) {
    const actual = locateWorkspaceEntry({ path: folderPath, fileId }, index.visible, 'folder')
    if (!actual.unavailable) row = index.byPath.get(actual.path)
  }
  return row?.dir ? describeTile(index, row, false, previewDetails(index, t, session, persisted)) : null
}

/**
 * Render just the current location from the same rows as the sidebar.
 * Only the iframe search catalogue needs a small serializable subset of those rows.
 */
export function workspaceView(
  t: ShellT,
  project: ProjectFocus | undefined,
  tree: WorkspaceSnapshot | undefined,
  room?: string,
  session?: DocumentOwner,
  store: Readonly<Record<string, unknown>> = {},
  trash?: readonly { id: string }[],
  projectRoot = project?.root ?? '',
): SpatialHostPayload {
  const index = workspaceIndex(tree)
  const defaultSkyUrl = skyArt(resolveHeroMoment(new Date().getHours()))
  const title = project?.title || leaf(projectRoot) || t('spatial.workspace')
  const board = workspaceBoard(index, projectRoot || 'default', title, {
      room, store, trash, describe: previewDetails(index, t, session, store),
    })
  const path = board.folderPath
  const self = path ? index.byPath.get(path) : undefined
  const caption = (key: string) => {
    const folder = index.byPath.get(key)
    if (index.isTheme(key)) return folder?.theme?.title || folder?.title || leaf(key)
    return stickerFace(store, 'dir-' + key).label || (folder && entryHint(folder)) || folder?.title || leaf(key)
  }
  return {
    ...board,
    caps: board.caps.map(cap => {
      const folder = cap.folderPath && !cap.tail ? index.byPath.get(cap.folderPath) : undefined
      return folder ? {...cap, label: caption(folder.path)} : cap
    }),
    projectRoot, defaultSkyUrl,
    skyUrl: self?.theme?.sky || defaultSkyUrl,
    title: path ? caption(path) : title,
    ...(self?.fileId && { folderId: self.fileId }),
    ...(self?.theme?.avatar && { logoUrl: self.theme.avatar }),
    ...(board.viewMode === 'theme-room' && { canDemoteTheme: true }),
    breadcrumbs: [{ label: title }, ...(path ? path.split('/').map((_, i, parts) => ({ label: caption(parts.slice(0, i + 1).join('/')) })) : [])],
    catalog: index.visible.map(({ path, title, fileId, dir }) => ({
      path, title, ...(fileId && { fileId }), ...(dir && { dir: true as const }),
    })),
  }
}
