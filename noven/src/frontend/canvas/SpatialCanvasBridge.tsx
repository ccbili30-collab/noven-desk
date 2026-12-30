import { saved as savedChoice, stash } from '../assistant/memory.ts'
import { StarterDialog,type Starter } from './StarterDialog.tsx'
import { TrashMenu,type TrashTarget } from './TrashMenu.tsx'
import {removePermanently} from './permanent.ts'
// The desk owns its layout and live sticker runtime even when no conversation loads.
import './spatial-runtime.ts'
import { resolveDisplayReference } from './desk-context.ts'
import { deskSelection } from './desk-selection.ts'
import { readDeskTheme } from '../styles/desk-theme.ts'
import { subscribeDisplayPreferences } from '../palettes.ts'
import { DeskCommands } from '../engineering/DeskCommands.tsx'
import {folderLabels} from './folder-target.ts'
import {moveOriginal} from './move-original.ts'
import { insertTile, placeOriginal, placePublished } from './desk-placement.ts'
import { parentDir, projectLayoutPath, workspaceIndex } from 'noven-ledger/workspace-model'
import { fetchWorkspaceSnapshot, listedLayout, workspaceIssue, folderOp } from '../workspace-api.ts'
import { bindReplyDesk } from './reply-note.ts'
import { DeskCreateDialog } from './DeskCreateDialog.tsx'
import { usePaperMotion } from './paper-motion.ts'
import { createInDesk, type Creation, type CreatePrompt } from './desk-creation.ts'
import { describeTheme, officialThemes } from './preset-seeds.ts'
import { pickedCover } from './picked-cover.ts'
import { CoverProblem } from './CoverProblem.tsx'
import { storeProjectImage } from './spatial-media.ts'
/**
 * Thin React Bridge for the Native DOM Spatial Canvas (`SpatialCanvasBridge.tsx`).
 *
 * Keeps drag/resize/physics inside `spatial-canvas.html` while syncing real
 * workspace directories, theme rooms (`.noven.json`), and `.noven/trash/` with
 * the host backend.
 * @module noven-shell/client/canvas/SpatialCanvasBridge
 *
 * [设计意图]
 * - 需求与理想：画布状态与磁盘真实目录及 `.noven/` 实时同步，外部修改后秒级可见且零后台空转。
 * - 实际实现：通过宿主桥接同步数据，用应用连接接收变化提示并按当前视图读取，媒体强制外置。
 * - 取舍考量：严禁重新引入 `setInterval` 轮询或全局 `MutationObserver` 扫描；前端路由 `api/noven-spatial` 须与内部桥 `api/noven-spatial-internal` 分前缀防冲突。
 * - 红线与升级条件：保持常态零空转开销与热刷新链路畅通；严禁保留旧卡/虚拟胶囊/JSON 假废纸篓双轨分支。
 */
import { lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { EMPTY_AI_EDITS } from '../ai-edits.ts'
import type { ProjectAddr } from '../project-address.ts'
import type { CanvasProps, FocusOverlay, ProjectFocus, WindowProps } from '../canvas.tsx'
import { SpatialAirPlane } from './SpatialAirPlane.tsx'
import {PromoteDialog,type Promotion} from './PromoteDialog.tsx'
import { DeskToolbar } from './DeskToolbar.tsx'
import type { DeskTools,DeskContext } from './spatial-bridge.ts'
import { LazyPanelBoundary } from '../ui/lazy-boundary.tsx'
import { canHostTheme, locateWorkspaceEntry, type WorkspaceFile } from 'noven-ledger/workspace-model'
import { CardHost } from './CardHost.ts'
import { FocusPanel } from './FocusPanel.tsx'
import { fmt } from '../locales.ts'
import { notifyUndo } from '../ui/interact.tsx'
import { motionPreference } from '../../controls/motion/timing.ts'
import { projectIssue, projectOp } from '../projects-api.ts'
import { subscribeNovenColorScheme } from '../editor-theme.ts'
import {
  visitedDesk,
  workspaceView,
  buildFolderDrawerData,
  resolveSpatialNodeAction,
  spatialBridge,
  spatialClipboard,
  type SpatialActionMessage,
  type SpatialClipboardItem,
  type SpatialHostPayload,
  type SourceTarget,
  type SpatialUiCopy,
} from './spatial-bridge.ts'
import { useLiveWorkspace, exposedSurface, visibleSurface } from './useLiveWorkspace.ts'
import { ImportDialog } from './ImportDialog.tsx'
import { useCanvasBackground } from './useCanvasScene.ts'
import { useReturnToWork } from './return-to-work.ts'
import { useDeskView, useRoomPath } from './useDeskView.ts'
import { useCanvasDrops } from './useCanvasDrops.ts'
import { asset } from '../art.ts'
import { searchLabels } from './workspace-search.ts'
import { copyPath } from './spatial-copy.ts'
import { spatialTrash, useTrash } from './spatial-trash.ts'

import { CanvasEntryMenu, type MenuSelection } from './CanvasEntryMenu.tsx'
import { LinkPicker, type LinkSelection } from './LinkPicker.tsx'
import { placementFailure, useLayoutNotice } from './LayoutNotice.tsx'
import { classifyWorkspaceFile, faceOwner, linkSource, scopeValue, shortcutTile, transferSticker, workspaceBoard } from 'noven-ledger/workspace-board'
import { openLayoutSession, projectLayoutId } from './layout-session.ts'

const CreateDialog = lazy(() => import('../creation.tsx').then(m => ({ default: m.CreateDialog })))

/**
 * Full-bleed Spatial Stage host bridging the high-FPS native DOM iframe with
 * real `pc/main` project data, simulator, and creation dialogs.
 */
export function SpatialCanvasBridge(p: WindowProps) {
  const project = p.useProject(value => value)
  const actions = useMemo(() => project && p.forProject(project), [p.forProject, project])
  const owner = useMemo(() => project && { root: project.root }, [project?.root])
  return project && actions && owner
    ? <WorkspaceCanvas key={JSON.stringify([project.root,project.directoryId])} {...p} {...actions} session={project.sessionId} owner={owner} currentProject={project} />
    : null
}

function WorkspaceCanvas(p: CanvasProps & { currentProject: ProjectFocus }) {
  const project = p.currentProject
  const incomingTree = p.useTree(v => v)
  const tree = !incomingTree?.scope || incomingTree.scope === project?.root ? incomingTree : undefined
  const edits = p.useEdits(p.session ?? '') ?? EMPTY_AI_EDITS
  const dialog = p.useStore(s => s.dialog)
  const closeDialog = useCallback(() => {
    if (project?.root) p.actions.closeDialog(project.root)
  }, [p.actions, p.session, project?.root])

  const hostRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const pack = p.useImportPack(project.root)
  const picker = useRef<typeof dialog>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const viewId = useMemo(() => crypto.randomUUID(), [p.session])
  const [iframeReady, setIframeReady] = useState(false)
  const [discarded,showTrashMenu]=useState<TrashTarget>()
  const [promotion,setPromotion]=useState<Promotion>()
  const [creating,setCreating]=useState<CreatePrompt>()
  const [menu, setMenu] = useState<MenuSelection>()
  const [link, setLink] = useState<LinkSelection>()
  const [drilledFolder, setDrilledFolder] = useRoomPath(tree)
  const folderBusy = useRef(false)
  const stagedFile = useRef<WorkspaceFile | null>(null)
  const observeFile = useCallback((file: WorkspaceFile | null) => { stagedFile.current = file }, [])
  const [starter,showStarter]=useState<Starter>()
  const [context,showContext]=useState<DeskContext>()
  const [tools,setTools]=useState<DeskTools & {scope:string}>()
  const clipItem = useSyncExternalStore(spatialClipboard.subscribe, spatialClipboard.get)
  const activeAddr: ProjectAddr = p.owner
  const activeAddrRef = useRef(activeAddr)
  activeAddrRef.current = activeAddr
  const projectRoot = project?.root ?? ''
  const anchor = p.useStore(state => state.focus[projectRoot] ?? null)
  const focus = useMemo(() => {
    if (!tree) return anchor
    if (anchor?.kind !== 'doc') return anchor
    const file = locateWorkspaceEntry(anchor, workspaceIndex(tree).visible)
    if (file.path === anchor.path && file.fileId === anchor.fileId && file.unavailable === anchor.unavailable) return anchor
    return { ...anchor, ...file, title: file.path === anchor.path ? anchor.title : file.path.split('/').at(-1) ?? anchor.title }
  }, [anchor, tree])
  const paperMotion = usePaperMotion(iframeRef, projectRoot, focus)
  const focusRef = useRef(focus)
  focusRef.current = focus
  const setFocus = useCallback((next: FocusOverlay | null) => {
    if (projectRoot) p.actions.setFocus(projectRoot, next)
  }, [p.actions, projectRoot])
  useLayoutEffect(() => {
    if (focus?.kind === 'doc' && !focus.unavailable && focus !== anchor) setFocus(focus)
  }, [focus, anchor, setFocus])
  const projectRootRef = useRef(projectRoot)
  projectRootRef.current = projectRoot
  const {items:trashItems,failed:trashFailed}=useTrash(projectRoot)
  // [设计意图] 排版与正文一样，读和提交都固定在打开时的项目。切换对话不能改变落点。
  const projectLayout = useMemo(() => {
    const ownerKey = projectLayoutId(projectRoot, project.workspaceId)
    const legacy = [JSON.stringify([projectRoot])]
    if (p.session) legacy.push(JSON.stringify([projectRoot, p.session]))
    return openLayoutSession(ownerKey,
      async () => p.readDoc(p.owner, projectLayoutPath),
      async (content, base, placement) => p.saveDoc(p.owner, projectLayoutPath, content, base, undefined, placement),
      legacy, projectRoot)
  }, [projectRoot, project.workspaceId])
  // [设计意图] 人手拖动与接手后的拖动共用同一个项目写入器，切页后仍归属原工作台。
  const saveBoard = useCallback((scope: string, before: unknown, after: unknown, observed: Readonly<Record<string, string>> | undefined) => {
    const fallback = scopeValue(projectLayout.get().data, 'noven.sp3:', scope)
    void projectLayout.edit('noven.sp3:' + scope, before, after, fallback, observed).catch((reason: unknown) => {
      if (projectLayout.get().status === 'conflict') p.refreshWorkspace?.()
      placementFailure(projectLayout, p.t, p.t('spatial.workspace'))(reason)
    })
  }, [projectLayout, p.refreshWorkspace, p.t])
  const layoutSnapshot = useSyncExternalStore(projectLayout.subscribe, projectLayout.get)
  const { data, saved, status: layoutStatus } = layoutSnapshot
  const layoutPending = saved !== undefined
  const activePersisted = saved ?? data
  const [createdPath, markCreated] = useState<string>()
  useEffect(() => {
    if (layoutStatus === 'ready') markCreated(undefined)
    else setMenu(undefined)
  }, [layoutStatus])
  useEffect(() => markCreated(undefined),[projectRoot])

  useEffect(() => {
    if (!projectRoot) return
    void spatialTrash.refresh(projectRoot)
  }, [projectRoot])

  // A fresh tree can describe entirely new originals at the same paths. Only
  // project it after resolving the layout for this revision, including on focus.
  const [checkedTree, setCheckedTree] = useState<typeof tree>()
  useEffect(() => {
    if (!projectRoot || !tree) return
    const listed = listedLayout(tree)
    if (listed === 'cached') return
    let current = true
    void projectLayout.reload(listed).catch(() => undefined).then(() => {
      if (current) setCheckedTree(tree)
    })
    return () => { current = false }
  }, [projectLayout, projectRoot, tree])

  const reloadAllFromDisk = useCallback(async (): Promise<void> => {
    if (!projectRoot || projectRoot !== projectRootRef.current) return
    p.refreshWorkspace?.()
    void spatialTrash.refresh(projectRoot)
    const current = focusRef.current
    const path = current?.kind === 'doc' ? current.path : current?.kind === 'workbench' ? stagedFile.current?.path : null
    if (path) p.refreshDoc(p.owner, path)
    await projectLayout.reload().catch(() => undefined)
  }, [p.refreshWorkspace, p.refreshDoc, p.session, projectLayout, projectRoot])

  useEffect(() => spatialTrash.onMutated(root => {
    if (root === projectRoot) void projectLayout.reload().catch(() => undefined)
  }), [projectLayout, projectRoot])

  const conversation = p.useConversation(item => item?.root === project.root ? item.id : undefined)
  useLiveWorkspace(iframeRef, project?.root, conversation, viewId, iframeReady, reloadAllFromDisk, p.onWorkspaceChange)

  // Sync central host `--nv-*` theme tokens & dark mode into the spatial canvas iframe.
  const pushTheme = useCallback(() => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    win.postMessage({ type: 'NOVEN_SPATIAL_THEME', ...readDeskTheme() }, window.location.origin)
  }, [])

  useEffect(() => {
    if (!iframeReady) return
    pushTheme()
    let pending = 0
    const onPalette = () => {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; pushTheme() })
    }
    const stopScheme = subscribeNovenColorScheme(onPalette)
    const stopDisplay = subscribeDisplayPreferences(onPalette)
    const motion = motionPreference()
    motion.addEventListener('change', onPalette)
    return () => {
      if (pending) cancelAnimationFrame(pending)
      stopScheme()
      stopDisplay()
      motion.removeEventListener('change', onPalette)
    }
  }, [iframeReady, pushTheme])

  const pendingEditor = p.pendingEditor
  const cardHost = useMemo(() => ({
    pendingEditor, directoryId: project.directoryId,
    importing: new Set<Promise<void>>(),
    refresh(fileId: string) {
      for (const frame of iframeRef.current?.contentDocument?.querySelectorAll<HTMLIFrameElement>('iframe.html-static-frame') ?? []) {
        const params = new URL(frame.src).searchParams
        if (params.get('fileId') === fileId || params.get('sourceId') === fileId) frame.src = frame.src
      }
    },
  }), [pendingEditor, project.directoryId])
  // Author navigation, including returning to a trial, has one owner. Allow an
  // immediate move without a manuscript, or wait for that exact editor to finish.
  const navOrder = useRef(0)
  const beforeMove = useCallback(() => {
    const order = ++navOrder.current
    const root = projectRootRef.current
    const flush = pendingEditor.current
    if (!flush) return
    return flush().then(ok => ok && order===navOrder.current && root===projectRootRef.current && pendingEditor.current===flush)
  }, [pendingEditor])
  const closeFocusAndRefresh = useCallback(async () => {
    const ready=beforeMove()
    if (ready && !await ready) return
    const current = focusRef.current
    paperMotion.close(current?.kind === 'doc' && !current.unavailable ? current.path : undefined)
    setFocus(null)
    spatialBridge.dispatch({ kind: 'closeFocus', sessionId: p.session, root: projectRootRef.current })
  }, [setFocus, p.session, beforeMove, paperMotion])

  // The shell owns the expanded work. Only the room path is local to a frame.
  const prevRootRef = useRef(projectRoot)
  useEffect(() => {
    if (prevRootRef.current !== projectRoot) {
      prevRootRef.current = projectRoot
      setDrilledFolder(null)
    }
  }, [projectRoot, setDrilledFolder])

  const visibleTree = !checkedTree?.scope || checkedTree.scope === projectRoot ? checkedTree : undefined
  // Layout checks can be queued behind a retry. Only a fresh, same-project
  // directory may identify new originals while the desk shows its last saved view.
  const documentTree = layoutPending ? tree : visibleTree

  const [packs, setPacks] = useState<Awaited<ReturnType<typeof officialThemes>>>([])
  useEffect(() => {
    if (packs.length) return
    let active = true
    void officialThemes().then(items => { if (active) setPacks(items) })
      .catch((error: unknown) => { if (active) notifyUndo({ text: workspaceIssue(p.t, error) }) })
    return () => { active = false }
  }, [packs.length, p.t])
  const uiCopy = useMemo<SpatialUiCopy>(() => ({
    folder: folderLabels(p.t),
    studioSearch: !!p.findWork,
    search: searchLabels(p.t),
    trash: p.t('spatial.trash'),
    trashHelp: p.t('spatial.trash.help'),
    trashError: p.t('spatial.trash.unavailable'),
    trashRetry: p.t('spatial.trash.retry'),
    trashAll: p.t('spatial.trash.all'),
    trashFolders: p.t('spatial.trash.folders'),
    trashFiles: p.t('spatial.trash.files'),
    trashEmpty: p.t('spatial.trash.empty'),
    heldLink: p.t('spatial.link.held'),
    missingLink: p.t('spatial.link.missing'),
    unverifiedLink: p.t('spatial.link.unverified'),
    retargetLink: p.t('spatial.link.retarget'),
    removeLink: p.t('spatial.link.remove'),
    restoreTrash: p.t('spatial.trash.restore'),
    roomOverview: p.t('spatial.desk.overview'),
    organizeDesk: p.t('spatial.desk.compose'),
    undoDesk: p.t('spatial.desk.undo'),
    projectScripts: p.t('spatial.desk.scripts'),
    projectGuide: p.t('spatial.desk.guide'),
    editLabel: p.t('spatial.menu.label'),
    webPage: p.t('spatial.focus.web'),
    runPage: p.t('spatial.focus.run'),
    stopPage: p.t('spatial.focus.stop'),
    closeFolder: p.t('canvas.tab.close'),
    promoteName: p.t('spatial.folder.promoteName'),
    cancel: p.t('ui.cancel'),
    themeBadge: p.t('spatial.folder.themeBadge'),
    enterTheme: p.t('spatial.folder.enterTheme'),
    officialThemes: packs.map(pack => describeTheme(pack, p.t)),
    hallBlank: p.t('spatial.hall.white'),
    hallBlankHint: p.t('spatial.hall.whiteHint'),
    hallFiles: p.t('spatial.hall.files'),
  }), [p.t, packs, p.findWork])

  const remember = p.useWorkbench(s => s.restoreCanvas)
  useReturnToWork(project,tree,remember,drilledFolder,setDrilledFolder,focus,setFocus)
  const visit = useMemo(() => p.visit?.root === projectRoot && layoutStatus === 'ready'
    ? visitedDesk(visibleTree, p.visit) : undefined, [visibleTree, p.visit, projectRoot, layoutStatus])
  const displayedFolder = visit ? visit.room : drilledFolder
  useEffect(() => {
    if (!displayedFolder || !visibleTree?.preview || !p.readFolder) return
    const controller = new AbortController()
    void p.readFolder(projectRoot, displayedFolder, controller.signal)
    return () => controller.abort()
  }, [displayedFolder, visibleTree, p.readFolder, projectRoot])
  const blankKey = 'noven.blank.' + JSON.stringify([projectRoot,project?.workspaceId])
  const [blank,setBlank]=useState('')
  const skipStarter=useMemo(()=>blank===blankKey || savedChoice(blankKey)==='1',[blank,blankKey])
  const payload = useMemo<SpatialHostPayload>(() => ({
    ...workspaceView(p.t, project, visibleTree, displayedFolder ?? undefined, p.owner, activePersisted, trashItems, projectRoot),
    skipStarter,
    trashFailed,
    emptyCopy: {
      title: p.t('spatial.empty.title'),
      hint: p.t('spatial.empty.hint'),
      action: p.t('spatial.empty.action'),
    },
    uiCopy,
  }), [skipStarter,activePersisted, displayedFolder, p.session, p.t, project, projectRoot, trashItems, trashFailed, uiCopy, visibleTree])
  const incomplete = visibleTree?.failed || !!visibleTree?.issues?.length
  const readingTree = !visibleTree || ((incomplete || listedLayout(visibleTree) === 'cached') && !!payload.isEmptyHall)
  const showBoard = iframeReady && !readingTree && layoutStatus !== 'loading'
  const surfaceVisible = p.visible !== false
  const interactive = showBoard && surfaceVisible && !visibleTree?.failed && layoutStatus === 'ready'
  const [revealTick, setRevealTick] = useState(0)
  const collapsedRef = useRef(false)
  useEffect(() => {
    const node = hostRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      const collapsed = rect.width < 1 || rect.height < 1
      if (collapsedRef.current && !collapsed) setRevealTick(tick => tick + 1)
      collapsedRef.current = collapsed
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(()=>{
    // A failed write freezes the desk. Preserve its geometry without accepting keyboard actions.
    const frame=iframeRef.current
    if(!frame)return
    frame.inert=!interactive
    const insert=frame.contentDocument?.querySelector<HTMLButtonElement>('#empty-add')
    if(insert)insert.disabled=!interactive
  },[interactive,iframeReady])
  useCanvasBackground(iframeRef, iframeReady, p.owner)
  const { snapshot: payloadRef, navigate: postToScope, afterSync, receive, sticker, cap: liveCap, deskKey, setDrawer } = useDeskView(
    p.session, iframeRef, showBoard, payload, setDrilledFolder, visibleTree, remember, activePersisted, focus?.kind === 'doc' && !focus.unavailable ? focus.path : undefined, visit)

  useLayoutEffect(() => p.observeDesk(purpose => {
    const frame = iframeRef.current
    if (!frame || (purpose==='placement' ? !iframeReady || visibleTree?.failed : !interactive || !visibleSurface(frame)) || !projectRoot || payload.projectRoot !== projectRoot || !visibleTree) return
    const view = deskSelection.current(frame.contentDocument, projectRoot, payload.scopeId)
    const selected = view && !visit ? deskSelection.resolve(view, payload.caps, payload.entitiesByCap) : undefined
    const cap = selected?.cap ?? liveCap
    return {
      viewId, root: projectRoot, room: payload.folderPath ?? '', cap,
      sticker: visit ? undefined : selected?.cap ? selected.sticker : sticker,
      surface: {
        frame, scope: payload.scopeId, observed: payload.observed, writer: projectLayout, saveBoard,
        reveal: async (room, capId, stickerId, current) => {
          const ready=beforeMove()
          if (ready && !await ready) return
          if (frame!==iframeRef.current || projectRoot!==projectRootRef.current || !current()) return
          setFocus(null)
          postToScope(room || null, { type:'NOVEN_SPATIAL_FOCUS_STICKER',capId,stickerId })
        },
        project: (room, store) => workspaceView(p.t, project, visibleTree, room, p.owner, store, trashItems, projectRoot),
        refresh: async () => {
          const [fresh] = await Promise.all([fetchWorkspaceSnapshot({root:projectRoot}), projectLayout.reload()])
          if (!fresh || fresh==='unchanged' || fresh.failed || fresh.preview || (fresh.scope && fresh.scope!==projectRoot)) return
          return {
            index:workspaceIndex(fresh),
            project:(room,store)=>workspaceView(p.t,project,fresh,room,p.owner,store,trashItems,projectRoot)
          }
        },
      },
      tiles: payload.entitiesByCap[cap?.id ?? ''] ?? [], layout: activePersisted,
      focus: visit ? undefined : focus?.kind === 'workbench' && stagedFile.current
          ? { ...stagedFile.current, title: stagedFile.current.path.split('/').at(-1) || focus.title }
          : focus ?? undefined,
      index: workspaceIndex(visibleTree),
    }
  }, iframeRef.current?.contentDocument ?? null), [p.observeDesk, saveBoard, beforeMove, postToScope, setFocus, p.t, p.owner, project, trashItems, projectLayout, activePersisted, viewId, projectRoot, visibleTree, interactive, iframeReady, payload, liveCap, sticker, focus, visit])

  const openFolderTarget = useCallback((path: string, fileId?: string): void => {
    const index = workspaceIndex(visibleTree)
    const folder = locateWorkspaceEntry({ path, ...(fileId && { fileId }) }, index.visible, 'folder')
    if (folder.unavailable || !index.byPath.get(folder.path)?.dir) {
      notifyUndo({ text: p.t('spatial.tree.reselect') })
      return
    }
    const resolved = resolveSpatialNodeAction(visibleTree, { kind: 'folder', path: folder.path })
    setFocus(null)
    if (resolved.kind === 'enterThemeRoom') {
      setDrilledFolder(resolved.folderPath)
      return
    }
    if (resolved.kind === 'selectRoomSpoke' || resolved.kind === 'openFolderDesk') {
      postToScope(resolved.roomFolder, { type: 'NOVEN_SPATIAL_SELECT_CAP', capId: resolved.capId })
      return
    }
  }, [setFocus, p.session, p.t, postToScope, visibleTree])

  // An on-desk reference opens its original in place. Only tree navigation changes rooms.
  const focusSticker = useCallback((path: string, title?: string, identity?: string, sourceAt?: SourceTarget) => {
    const row = workspaceIndex(documentTree).byPath.get(path)
    const fileId = identity ?? row?.fileId
    if ((!row || row.dir) && !identity) return
    setFocus({ kind: 'doc', path, ...(sourceAt && { sourceAt }), ...(fileId && { fileId }), title: title ?? row?.title ?? path })
  }, [setFocus, documentTree])

  const openFileTarget = useCallback((path: string, title?: string, fileId?: string, target?: 'desk' | SourceTarget, reveal = false): void => {
    const picked = locateWorkspaceEntry({ path, ...(fileId && { fileId }) }, workspaceIndex(documentTree).visible)
    if (picked.unavailable) {
      notifyUndo({ text: p.t('spatial.focus.sourceLost') })
      return
    }
    const resolved = resolveSpatialNodeAction(documentTree, { kind: 'file', path: picked.path, ...(path === picked.path && title && { title }) })
    if (resolved.kind !== 'openFile') return
    const layout = projectLayout.get()
    if (target === 'desk') {
      // A hidden sticker still has a tree entry. Keep the current document until a real tile can be selected.
      const stickerId = 'file-' + resolved.path
      const index = workspaceIndex(documentTree)
      const board = layout.status === 'ready' && !documentTree?.failed
        ? workspaceBoard(index, projectRoot, project.title ?? projectRoot, { room: resolved.roomFolder ?? '', store: layout.data })
        : undefined
      const placed = board?.entitiesByCap[resolved.capId]?.some(tile => tile.id === stickerId && tile.fileId === picked.fileId)
      if (placed) {
        postToScope(resolved.roomFolder, { type: 'NOVEN_SPATIAL_FOCUS_STICKER', capId: resolved.capId, stickerId })
        setFocus(null)
      } else {
        const tucked = index.byPath.get(resolved.path)?.treeOnly || board?.tuckedByCap?.[resolved.capId]?.some(tile => tile.id === stickerId)
        notifyUndo({ text: p.t(tucked ? 'spatial.tree.stickerTucked' : 'spatial.tree.deskUnavailable') })
      }
    } else {
      if (layout.status === 'ready') postToScope(resolved.roomFolder, { type: 'NOVEN_SPATIAL_SELECT_CAP', capId: resolved.capId })
      focusSticker(resolved.path, resolved.title, picked.fileId, target)
    }
    if (reveal || target) spatialBridge.dispatch({ root: projectRoot, sessionId: p.session, kind: 'revealEntry', path:resolved.path, keepFocus:!!target && target !== 'desk' })
  }, [focusSticker, p, postToScope, projectLayout, documentTree, project.title, projectRoot])

  const promoteFolderToTheme = useCallback((folderPath:string,fileId?:string) => {
    const root=projectRootRef.current
    const row=workspaceIndex(visibleTree).byPath.get(folderPath)
    if (!root||folderBusy.current||project?.root!==root||!fileId||!row?.dir||row.fileId!==fileId||
        !canHostTheme(folderPath.split('/').at(-1)??''))return notifyUndo({text:p.t('spatial.tree.reselect')})
    setFocus(null)
    setPromotion({root,fileId,path:folderPath,title:row.title})
  },[visibleTree,project?.root,p.t,setFocus])

  const demoteFolderTheme = useCallback((folderPath: string, fileId?: string): void => {
    const root = projectRootRef.current
    const addr = activeAddrRef.current
    const name = folderPath.split('/').at(-1) ?? ''
    if (folderBusy.current || !root || !canHostTheme(name) || project?.root !== root) return
    const index = workspaceIndex(visibleTree)
    if (!fileId || index.byPath.get(folderPath)?.fileId !== fileId) return
    const parent = index.byPath.get(parentDir(folderPath))
    folderBusy.current = true
    void (async () => {
      await folderOp(addr, { op: 'demote_theme', fileId, path: folderPath })
      await reloadAllFromDisk()
      // A later navigation or editor always wins over a slow demotion.
      const live = payloadRef.current
      if (root !== projectRootRef.current || focusRef.current || live.folderId !== fileId || live.folderPath !== folderPath) return
      if (parent) openFolderTarget(parent.path, parent.fileId)
      else setDrilledFolder(null)
    })().catch((error: unknown) => notifyUndo({ text: fmt(p.t, 'ui.receipt.failedReason', { name, reason: workspaceIssue(p.t, error) }) })).finally(() => { folderBusy.current = false })
  }, [openFolderTarget, p.t, project?.root, reloadAllFromDisk, setDrilledFolder, visibleTree])

  // Send the memoized board projection when its inputs change.
  const scopeRef = useRef('')
  scopeRef.current = payload.scopeId
  useEffect(() => { showStarter(undefined); showContext(undefined); setLink(undefined); setMenu(undefined); setCreating(undefined); setPromotion(undefined);showTrashMenu(undefined) }, [projectRoot, payload.scopeId])
  useEffect(() => {
    if (!showBoard || !surfaceVisible) return
    const win = iframeRef.current?.contentWindow
    if (!win) return
    const shown = win.document.querySelector<HTMLElement>('#folder-drawer-bg.open .fd-drawer')?.dataset
    const drawer = shown?.folderPath && { path: shown.folderPath, fileId: shown.folderId,
      fresh: buildFolderDrawerData(p.t, visibleTree, shown.folderPath, p.owner, activePersisted, shown.folderId) }
    win.postMessage({ type: 'NOVEN_SPATIAL_SYNC', payload: { ...payloadRef.current, visit, drawer, deskKey, sessionId: p.session, persisted: activePersisted, trash: trashItems } }, window.location.origin)
    win.dispatchEvent(new Event('resize'))
    if (!visit) afterSync()
  }, [activePersisted, afterSync, deskKey, trashItems, showBoard, surfaceVisible, revealTick, p.session, payload, visit])

  // Push live AI active operations (green running beam / liquid blur mist) into spatial canvas.
  useEffect(() => {
    if (!iframeReady) return
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'NOVEN_SPATIAL_AI_ACTIVE', ops: edits.activeOps },
      window.location.origin,
    )
  }, [edits.activeOps, iframeReady])

  // Hot-reload spatial layout & trigger Swarm playback on settled AI tool calls.
  const lastAiSeqRef = useRef(0)
  useEffect(() => { lastAiSeqRef.current = 0 }, [p.session])
  useEffect(() => {
    const res = edits.lastResult
    if (!res || res.seq === lastAiSeqRef.current || (res.project && res.project !== projectRoot)) return
    lastAiSeqRef.current = res.seq

    if (iframeReady && !res.visibleAtSource) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'NOVEN_SPATIAL_AI_RESULT', result: res },
        window.location.origin,
      )
    }

    if (res.spatialDeltas.length > 0) void reloadAllFromDisk().catch(() => undefined)
  }, [edits.lastResult, iframeReady, reloadAllFromDisk, projectRoot])

  // Sync unified clipboard availability into spatial-canvas.html so right-click Paste enables cleanly.
  useEffect(() => {
    if (!iframeReady) return
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'NOVEN_SPATIAL_CLIPBOARD', hasItem: !!clipItem && clipItem.root === projectRoot },
      window.location.origin,
    )
  }, [clipItem, iframeReady, projectRoot])

  // [设计意图] 展开助手时项目按钮仍须可点。助手固定在左栏，作品区始终使用完整的工具栏。
  // 不再按译文宽度叠放浮钮，窄屏也不允许遮住刷新、废纸篓或正在编辑的文件。
  useEffect(() => {
    if (!iframeReady) return
    iframeRef.current?.contentWindow?.postMessage({ type: 'NOVEN_SPATIAL_PAUSE', paused: focus !== null || !surfaceVisible }, window.location.origin)
  }, [focus, iframeReady, surfaceVisible])

  useEffect(() => {
    const frame = iframeRef.current
    if (!interactive || !frame?.contentDocument || focus || creating) return
    return bindReplyDesk(frame.contentDocument, prompt => {
      const live = payloadRef.current
      if (!visibleSurface(frame) || projectRoot !== projectRootRef.current ||
          live.scopeId !== prompt.scope || projectLayout.get().status !== 'ready') return false
      setCreating(prompt)
      return true
    })
  }, [interactive, focus, creating, projectRoot, projectLayout, payloadRef])
  const create = useCallback(async (action: Creation, replyText?:string, identified?:(id:string)=>void) => {
    const scope = scopeRef.current, root = projectRoot
    const folder = action.kind === 'createFolderCap'
    if (folder && folderBusy.current) return p.t('spatial.tree.reselect')
    if (folder) folderBusy.current = true
    try {
      return await createInDesk({
        root, addr: activeAddrRef.current, board: payloadRef.current, layout: projectLayout, packs, t: p.t,
        here: () => scope === scopeRef.current && root === projectRootRef.current && p.currentRoot() === root,
        has: path => workspaceIndex(visibleTree).byPath.has(path),
        reload: reloadAllFromDisk, markCreated, ...(identified&&{identified}),
        startNote: (path, title) => {
          if (focusRef.current) return
          paperMotion.draft(path)
          setFocus({kind:'doc',path,title,startWriting:true})
        },
        created: () => showStarter(current=>current?.root===root?undefined:current),
        enter(room, tab) {
          if (tab) postToScope(room, { type:'NOVEN_SPATIAL_SELECT_CAP',capId:'dir-'+tab })
          if (!folder) { setFocus(null); setDrilledFolder(room) }
        },
      },action,replyText)
    } finally {
      if (folder) folderBusy.current = false
    }
  }, [projectRoot,projectLayout,packs,p,visibleTree,reloadAllFromDisk,postToScope,setFocus,setDrilledFolder,paperMotion])
  const paste = useCallback((capId: string, clip: SpatialClipboardItem, mode: 'clone' | 'portal', cell?: DeskContext['cell']) => {
    const live = payloadRef.current
    const cap = live.caps.find(item => item.id === capId)
    const state = projectLayout.get()
    if (!cap || state.status !== 'ready') return
    if (clip.root !== projectRootRef.current || p.currentRoot() !== clip.root) { notifyUndo({ text: p.t('spatial.menu.clipMismatch') }); return }
    const source = linkSource(workspaceIndex(visibleTree), state.data, clip.source, clip)
    if (!source) { notifyUndo({ text: p.t('spatial.menu.pasteMissing') }); return }
    if (mode === 'portal' || source.url) {
      const tile = mode === 'portal' ? shortcutTile(source, 'portal-' + crypto.randomUUID())
        : { ...source, id: 'web-' + crypto.randomUUID() }
      void insertTile(live, projectLayout, cap.id, tile, cell?.col, cell?.row)
        .catch(placementFailure(projectLayout, p.t))
    } else {
      const path = source.folderPath || source.path
      const toDir = live.viewMode === 'project-home' ? '' : cap.folderPath
      if (!path || toDir === undefined) return
      void projectLayout.flush().then(() => copyPath(clip.root, { path, ...(source.fileId && { fileId: source.fileId }) },
        { path: toDir, ...(cap.fileId && { fileId: cap.fileId }) }))
        .then(async path => {
          const here=()=>clip.root===projectRootRef.current && live.scopeId===payloadRef.current.scopeId
          if (cell) try {
            await placePublished(live,projectLayout,cap.id,path,cell,{root:clip.root},here,p.t('spatial.tree.reselect'))
          } catch {
            if (here() && projectLayout.get().status==='ready') notifyUndo({ text:fmt(p.t,'spatial.layout.notPlaced',{path}) })
            else if (here()) markCreated(path)
          }
          await reloadAllFromDisk()
        })
        .catch(placementFailure(projectLayout, p.t, source.title))
    }
  }, [p, projectLayout, reloadAllFromDisk, visibleTree])

  // Listen to actions posted from spatial-canvas.html.
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== window.location.origin) return
      if (event.source !== iframeRef.current?.contentWindow) return
      const data = event.data as { type?: string; projectRoot?: string; scope?: string; action?: SpatialActionMessage } | null
      if (!data || typeof data !== 'object') return
      if (data.type === 'NOVEN_SPATIAL_READY') {
        setIframeReady(true)
        return
      }
      if (data.type !== 'NOVEN_SPATIAL_ACTION' || !data.action) return
      const action = data.action
      if (action.kind !== 'ready' && (data.projectRoot !== projectRootRef.current ||
        (action.kind !== 'persistState' && data.scope !== scopeRef.current))) return
      if (action.kind === 'ready') {
        setIframeReady(true)
      } else if (action.kind === 'deskContext') {
        setMenu(undefined)
        showContext(action)
      } else if (action.kind === 'tools') {
        showContext(prev=>prev?.cap===action.cap?prev:undefined)
        setTools({...action,scope:scopeRef.current})
      } else if (action.kind === 'drawer') {
        const { path, fileId } = action
        setDrawer(path && fileId && workspaceIndex(visibleTree).byPath.get(path)?.fileId === fileId
          ? { scope: scopeRef.current, path, fileId } : undefined)
      } else if (action.kind === 'starter') {
        const root=projectRootRef.current
        const board=payloadRef.current
        if(!root||board.viewMode==='theme-room'||!board.caps.some(cap=>cap.id===action.capId))return
        if(action.id==='blank' && board.isEmptyHall){
          const key='noven.blank.'+JSON.stringify([root,project?.workspaceId])
          stash(key,'1')
          setBlank(key)
          return
        }
        showStarter({root,capId:action.capId,id:action.id,...(board.folderId && {parentId:board.folderId})})
      } else if (action.kind === 'searchTree') {
        if(p.findWork) p.findWork()
        else window.dispatchEvent(new CustomEvent('noven:tree-search-toggle',{detail:'focus'}))
      } else if (action.kind === 'importIntoProject') {
        const root = projectRootRef.current
        if (!root) return
        const board=payloadRef.current
        const cap=board.caps.find(item=>item.id===action.capId)
        if(board.viewMode!=='project-home' && (!cap?.fileId || !cap.folderPath || cap.fileId!==action.parentId ||
          workspaceIndex(visibleTree).byPath.get(cap.folderPath)?.fileId!==action.parentId)){
          notifyUndo({text:p.t('spatial.tree.reselect')})
          return
        }
        const folder=cap?.fileId && cap.folderPath ? {fileId:cap.fileId,path:cap.folderPath}:undefined
        picker.current = { root, kind: 'import',...(folder&&{folder}) }
        fileInputRef.current?.click()
      } else if (action.kind === 'view') {
        receive(action)
      } else if (action.kind === 'entryMenu') {
        showContext(undefined)
        const rect = iframeRef.current?.getBoundingClientRect()
        const root = projectRootRef.current
        if (rect && root) setMenu(previous => previous && previous.root === root && previous.scope === scopeRef.current &&
          previous.capId === action.capId && previous.id === action.id ? undefined : {
          root, scope: scopeRef.current, capId: action.capId, id: action.id, fileId: action.fileId,
          x: rect.left + action.x, y: rect.top + action.y,
        })
      } else if (action.kind === 'transferSticker') {
        const live = payloadRef.current
        if (!projectRootRef.current || projectLayout.get().status !== 'ready') return
        const cap = live.caps.find(c => c.id === action.capId)
        if (action.capId !== null && (!cap || cap.fileId !== action.parentId)) {
          notifyUndo({ text: p.t('spatial.tree.reselect') })
          return
        }
        void projectLayout.update(state => transferSticker(state,
          { scope: action.fromScope, cap: action.fromCap },
          cap ? { scope: live.scopeId, cap: cap.id, col:action.col, row:action.row, visible:live.entitiesByCap[cap.id] } : null, action.stickerId), live.observed)
          .catch(placementFailure(projectLayout, p.t, action.stickerId))
      } else if (action.kind === 'reorderSpoke') {
        const live = payloadRef.current
        const cap = live.caps.find(row => row.id === action.capId)
        const before = live.caps.find(row => row.id === action.before)
        if (!cap?.folderPath || cap.tail || !projectRootRef.current || (action.before !== null && !before?.folderPath)) return
        void folderOp({ root: projectRootRef.current }, { op: 'reorder_spoke', fileId: action.fileId, path: cap.folderPath, before: before?.tail ? null : before?.folderPath?.split('/').at(-1) ?? null })
          .then(() => reloadAllFromDisk())
          .catch((reason: unknown) => notifyUndo({ text: fmt(p.t, 'ui.receipt.failedReason', { name: cap.label, reason: workspaceIssue(p.t, reason) }) }))
      } else if (action.kind === 'undoBlocked') {
        notifyUndo({ text: p.t('spatial.layout.undoChanged') })
      } else if (action.kind === 'refreshTrash') {
        void spatialTrash.refresh(projectRootRef.current)
      } else if (action.kind === 'refreshCanvas') {
        void reloadAllFromDisk()
      } else if (action.kind === 'closeFocus') {
        closeFocusAndRefresh()
      } else if (action.kind === 'renameScope' && action.title.trim()) {
        const nextTitle = action.title.trim()
        const root = projectRootRef.current
        if (!root) return
        if (action.themePath) {
          // 主题房间标题 = 该主题的显示名，只写它自己的门牌元数据，绝不改项目名。
          const path = action.themePath
          const name = path.split('/').at(-1) ?? path
          void folderOp(activeAddrRef.current, { op: 'rename_theme', path, fileId: action.fileId, title: nextTitle }).then(() => reloadAllFromDisk())
            .catch((error: unknown) => notifyUndo({ text: fmt(p.t, 'ui.receipt.failedReason', { name, reason: workspaceIssue(p.t, error) }) }))
        } else {
          void projectOp({ op: 'rename', root, title: nextTitle })
            .catch((error: unknown) => notifyUndo({ text: projectIssue(p.t, error) }))
        }
      } else if (action.kind === 'requestCreation') {
        setCreating({ ...action, scope: scopeRef.current, replyText: undefined })
      } else if (action.kind === 'createRealSticker' || action.kind === 'createWebSticker' || action.kind === 'createFolderCap') {
        void create(action).then(message => {
          if (!message) return
          notifyUndo({ text:message })
        })
      } else if (action.kind === 'editFace' || action.kind === 'persistState') {
        const root = projectRootRef.current
        if (!root || projectLayout.get().status !== 'ready') return
        let job: Promise<void>
        if (action.kind === 'editFace') {
          const board = payloadRef.current
          const tile = board.entitiesByCap[action.capId]?.find(item => item.id === action.id)
          if (!tile || tile.unavailable || tile.fileId !== action.fileId || faceOwner(tile) !== action.owner) return
          if (typeof action.value !== 'string' || !['label', 'cover', 'illustration'].includes(action.field)) return
          if (action.field === 'illustration' && (action.value !== '' || !tile.illustration)) return
          if (action.field === 'cover' && action.value !== '__none__' && !action.value.startsWith('data:image/')) return
          if (action.field === 'cover' && action.value !== '__none__') {
            const doc=iframeRef.current?.contentDocument
            if (doc) pickedCover({
              doc,root,cap:action.capId,tile,url:action.value,writer:projectLayout,
              observed:board.observed,failed:placementFailure(projectLayout,p.t,tile.title)
            })
            return
          }
          job = projectLayout.editFace(tile, action.field, action.value, data => storeProjectImage(root, data), board.observed)
        } else {
          const { scope, key, before, value } = action
          if (action.projectRoot !== root || !scope) return
          if (scope !== 'ws:' + root && !(scope.startsWith('dir:') && workspaceIndex(visibleTree).desks(scope.slice(4)).length)) return
          if (key === 'noven.sp3:' + scope) {
            return saveBoard(scope, before, value, action.observed)
          } else if (key === 'noven.sp3.media:' + scope) {
            job = projectLayout.editMedia(key, before, value, data => storeProjectImage(root, data), action.observed)
          } else return
        }
        void job.catch((reason: unknown) => {
          if (projectLayout.get().status === 'conflict') p.refreshWorkspace?.()
          placementFailure(projectLayout, p.t, p.t('spatial.workspace'))(reason)
        })
      } else if (action.kind === 'peekFolder') {
        const state = projectLayout.get()
        const folderData = buildFolderDrawerData(p.t, visibleTree, action.folderPath, p.owner, state.saved ?? state.data, action.fileId)
        if (folderData) iframeRef.current?.contentWindow?.postMessage({
          type: 'NOVEN_SPATIAL_OPEN_DRAWER', folderData, folderPath: folderData.folderPath,
        }, window.location.origin)
        else notifyUndo({ text: p.t('spatial.tree.reselect') })
      } else if (action.kind === 'drillDownFolder') {
        openFolderTarget(action.folderPath, action.fileId)
      } else if (action.kind === 'promoteFolderToTheme') {
        promoteFolderToTheme(action.folderPath, action.fileId)
      } else if (action.kind === 'demoteFolderTheme') {
        demoteFolderTheme(action.folderPath, action.fileId)
      } else if (action.kind === 'renameFolder' && action.folderPath && action.name.trim()) {
        const root = projectRootRef.current
        if (!root) return
        const nextName = action.name.trim()
        void folderOp({ root }, { op: 'rename', path: action.folderPath, fileId: action.fileId, name: nextName }).then(result => {
          if (result.path) spatialBridge.dispatch({ root, kind: 'relocated', from: action.folderPath, to: result.path })
        }).catch((reason: unknown) => notifyUndo({ text: fmt(p.t, 'ui.receipt.failedReason', { name: nextName, reason: workspaceIssue(p.t, reason) }) }))
      } else if (action.kind === 'placeOnDesk') {
        const live = payloadRef.current
        const cap = live.caps.find(item => item.id === action.capId)
        if (!cap || cap.fileId !== action.parentId || !action.fileId) return
        void placeOriginal(live, workspaceIndex(visibleTree), projectLayout, action,
          { cap: cap.id, ...(action.col !== undefined && { col: action.col }), ...(action.row !== undefined && { row: action.row }) },
          reloadAllFromDisk).catch(placementFailure(projectLayout, p.t))
      } else if (action.kind === 'setSpoke' || action.kind === 'moveIntoFolder') {
        const scope = scopeRef.current, root = projectRootRef.current
        if (folderBusy.current || !root || !action.fileId || projectLayout.get().status !== 'ready' || project?.root !== root) return
        const room = payloadRef.current.folderPath
        const index = workspaceIndex(visibleTree)
        folderBusy.current = true
        void (async () => {
          await projectLayout.flush()
          if (root !== projectRootRef.current || scope !== scopeRef.current) return
          if (action.kind === 'moveIntoFolder') {
            const { from, toDir, toDirId, fileId } = action
            if (!from || !toDir) return
            return moveOriginal({root,from,toDir,toDirId,fileId},{t:p.t,index,layout:projectLayout,reload:reloadAllFromDisk})
          } else {
            const { folderPath: path, fileId, connected } = action
            if (!room || parentDir(path) !== room || index.byPath.get(path)?.fileId !== fileId) return
            await folderOp({ root }, { op: 'set_spoke', path, fileId, connected })
          }
          await reloadAllFromDisk()
          if (action.kind === 'setSpoke' && room && root === projectRootRef.current && scope === scopeRef.current)
            postToScope(room, { type: 'NOVEN_SPATIAL_SELECT_CAP', capId: 'dir-' + (action.connected ? action.folderPath : room) })
        })().catch(placementFailure(projectLayout, p.t)).finally(() => { folderBusy.current = false })
      } else if (action.kind === 'popBreadcrumb') {
        if (action.index === 0) setDrilledFolder(null)
        else if (payloadRef.current.folderPath) openFolderTarget(payloadRef.current.folderPath.split('/').slice(0, action.index).join('/'))
      } else if (action.kind === 'copyEntity') {
        const root = projectRootRef.current
        const tile = payloadRef.current.entitiesByCap[action.capId]?.find(item => item.id === action.id)
        if (root && tile && !tile.unavailable) {
          const original = tile.portalTarget ?? tile
          spatialClipboard.copy({ root, source: original.id, fileId: original.fileId })
        }
      } else if (action.kind === 'pasteEntity') {
        const clip = spatialClipboard.get()
        if (clip) paste(action.capId, clip, action.mode, action.cell)
      } else if (action.kind === 'trashWeb') {
        const root = projectRootRef.current
        const tile = Object.values(payloadRef.current.entitiesByCap).flat()
          .find(row => row.id === action.id && !row.isPortal && row.entityKind === 'web.url')
        if (root && tile) {
          void projectLayout.flush().then(() => spatialTrash.trashWeb(root, tile.id, tile.title))
            .catch(placementFailure(projectLayout, p.t, tile.title))
        }
      } else if (action.kind === 'trashPath' && action.path) {
        const curRoot = projectRootRef.current
        void projectLayout.flush().then(() => spatialTrash.trashEntries(curRoot, [action], action.title)).then(async items => {
          if (!items.length) return
          if (drilledFolder === action.path || drilledFolder?.startsWith(`${action.path}/`)) setDrilledFolder(null)
          await reloadAllFromDisk()
        }).catch(placementFailure(projectLayout, p.t, action.title ?? action.path))
      } else if (action.kind === 'retargetLink') {
        const live = payloadRef.current
        const tile = live.entitiesByCap[action.capId]?.find(item => item.id === action.id)
        if (tile?.unavailable && tile.portalTarget && !tile.trashId) {
          setLink({ root: projectRootRef.current, scope: live.scopeId, cap: action.capId, id: tile.id, target: tile.portalTarget.id, fileId: tile.portalTarget.fileId })
        }
      } else if (action.kind === 'restoreTrash') {
        void spatialTrash.restore(projectRootRef.current, action.id).then(() => reloadAllFromDisk())
      } else if (action.kind === 'trashActions' && typeof action.id === 'string') {
        const node = iframeRef.current?.contentDocument?.querySelector<HTMLElement>(
          '#trash-board.open .tb-tile[data-tid="'+ CSS.escape(action.id) +'"] [data-action=more]')
        if (node) showTrashMenu({id:action.id,node})
      } else if (action.kind === 'emptyTrash') {
        void removePermanently(p.t,projectRootRef.current,action.ids).then(() => reloadAllFromDisk())
      } else if (action.kind === 'openFocus') {
        if (action.entityKind === 'workbench.stage') {
          p.openWorkbench()
        } else if (action.entityKind === 'workspace.doc' && action.path) {
          if (action.fromSearch && action.fileId) spatialBridge.dispatch({ root:projectRoot, sessionId:p.session,
            kind:'openDoc', path:action.path, fileId:action.fileId, reveal:true })
          else {
            if (action.stickerId) paperMotion.begin(action.stickerId, action.path)
            focusSticker(action.path, action.title, action.fileId)
          }
        }
      }
    }
    window.addEventListener('message', onMessage)
    return () => { window.removeEventListener('message', onMessage) }
  }, [closeFocusAndRefresh, paperMotion, saveBoard, focusSticker, demoteFolderTheme, openFolderTarget, p, project?.root, promoteFolderToTheme, reloadAllFromDisk, projectLayout, visibleTree, drilledFolder, receive, postToScope, paste, create, projectRoot])

  // Subscribe to left-tree / session-header bridge events.
  useEffect(() => spatialBridge.subscribeCanvas(async event => {
    if (event.root !== projectRootRef.current) return
    if (event.kind !== 'relocated' && event.kind !== 'pinReference' && event.kind !== 'revealEntry' && event.kind !== 'revealTrash' && event.kind !== 'closeFocus') {
      const ready=beforeMove()
      if (ready && !await ready) return
    }
    if (event.kind === 'openReference') {
      if (event.sessionId !== undefined && event.sessionId !== p.session) return
      const order = navOrder.current
      const state = projectLayout.get()
      const target = await resolveDisplayReference(workspaceIndex(visibleTree), state.saved ?? state.data, event.ref)
      if (order !== navOrder.current || event.root !== projectRootRef.current) return
      if (!target || (target.kind==='desk' && state!==projectLayout.get())) {
        notifyUndo({ text: p.t('spatial.link.missing') })
        return
      }
      if (target.kind==='entry') {
        const {path,dir,title,fileId}=target.item
        if (dir) openFolderTarget(path,fileId)
        else openFileTarget(path,title,fileId)
      } else {
        setFocus(null)
        const {room,capId,stickerId}=target
        postToScope(room,stickerId
          ? { type: 'NOVEN_SPATIAL_FOCUS_STICKER', capId, stickerId }
          : { type: 'NOVEN_SPATIAL_SELECT_CAP', capId })
      }
    } else if (event.kind === 'placeLink') {
      const live = payloadRef.current
      if (!iframeReady || !live.activeCap || projectLayout.get().status !== 'ready') {
        notifyUndo({ text: p.t('spatial.tree.offline') })
        return
      }
      setFocus(null)
      paste(live.activeCap, event, 'portal')
    } else if (event.kind === 'relocated') {
      const moved = (path: string) => path === event.from || path.startsWith(event.from + '/') ? event.to + path.slice(event.from.length) : path
      // Room selection already follows the original directory identity on the next tree refresh.
      const prev = focusRef.current
      if (prev?.kind === 'doc' && !prev.fileId && moved(prev.path) !== prev.path) {
        const path = moved(prev.path)
        p.ensureDoc(p.owner, path)
        setFocus({ ...prev, path, title: path.split('/').at(-1) ?? prev.title })
      }
      void reloadAllFromDisk()
    } else if (event.kind === 'drillDownFolder') {
      openFolderTarget(event.folderPath, event.fileId)
    } else if (event.kind === 'promoteFolderToTheme') {
      promoteFolderToTheme(event.folderPath,event.fileId)
    } else if (event.kind === 'demoteFolderTheme') {
      demoteFolderTheme(event.folderPath, event.fileId)
    } else if (event.kind === 'openDoc') {
      openFileTarget(event.path, event.title, event.fileId, event.target, event.reveal)
    } else if (event.kind === 'popToRoot') {
      iframeRef.current?.contentWindow?.postMessage({type:'NOVEN_SPATIAL_HOME',projectRoot},window.location.origin)
      setDrawer(undefined)
      setDrilledFolder(null)
      setFocus(null)
    }
  }, {
    root: projectRoot, session: p.session,
    route(kind) {
      if (projectRoot !== projectRootRef.current || !visibleSurface(hostRef.current)) return 'wait'
      if (kind === 'relocated') return 'deliver'
      // [设计意图] 原稿按最新目录打开。冻结的画布不接手切房间请求，也不在排版保存后补做。
      if (layoutPending) {
        if (kind !== 'openDoc') return 'blocked'
        return tree && !tree.failed && !tree.preview ? 'deliver' : 'wait'
      }
      return showBoard && visibleTree === tree && visibleSurface(iframeRef.current) ? 'deliver' : 'wait'
    },
  }), [beforeMove, tree, projectRoot, showBoard, layoutPending, setFocus, projectLayout, reloadAllFromDisk, demoteFolderTheme, openFileTarget, openFolderTarget, p, project?.root, promoteFolderToTheme, visibleTree, postToScope, paste])

  useCanvasDrops({
    frame: iframeRef, root: projectRoot, ready: interactive && focus === null,
    payload: payloadRef, tree: visibleTree, layout: projectLayout, reload: reloadAllFromDisk, t: p.t,
  })

  // Trigger file picker when dialog is 'import'.
  useEffect(() => {
    if (dialog?.root === projectRoot && dialog.kind === 'import') {
      picker.current = dialog
      fileInputRef.current?.click()
      closeDialog()
    }
  }, [closeDialog, dialog, p.session, projectRoot])

  // Close focus overlay on Escape.
  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !exposedSurface(hostRef.current)) return
      if (e.target instanceof Element && e.target.closest('.nv-chat,.nv-engineering,.nv-side input,.nv-side [contenteditable]')) return
      const layers = document.querySelectorAll<HTMLElement>('[aria-modal="true"],[role="menu"]')
      if (!Array.from(layers).some(layer => layer.getClientRects().length)) closeFocusAndRefresh()
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [closeFocusAndRefresh, focus])

  const notice = useLayoutNotice({
    layout: projectLayout, snapshot: layoutSnapshot, t: p.t, tree: visibleTree,
    created: createdPath, readTree: readingTree || incomplete ? p.refreshWorkspace : undefined,
  })
  const inPanel = focus !== null && layoutPending
  return (
    <div className="nv-sp-host" ref={hostRef} data-visiting={visit && p.visit?.path}>
      <CoverProblem frame={iframeRef} root={projectRoot} ready={iframeReady}/>
      <SpatialAirPlane t={p.t} root={projectRoot}/>
      {discarded && <TrashMenu root={projectRoot} t={p.t} target={discarded}
        close={()=>showTrashMenu(undefined)} refresh={()=>{void reloadAllFromDisk()}}/>}
      {promotion && promotion.root===projectRoot && <PromoteDialog key={promotion.fileId} t={p.t} target={promotion}
        here={()=>promotion.root===projectRootRef.current&&p.currentRoot()===promotion.root}
        close={()=>setPromotion(undefined)}
        enter={()=>{setFocus(null);setDrilledFolder(promotion.path);void reloadAllFromDisk()}}/>}
      {starter && starter.root===projectRoot && payload.viewMode!=='theme-room' && starter.parentId===payload.folderId &&
        <StarterDialog target={starter} t={p.t} themes={uiCopy.officialThemes} create={create}
          close={()=>showStarter(current=>current===starter?undefined:current)}
          next={(kind,initial)=>{
            showStarter(undefined)
            const id=kind==='doc'?'note':kind==='theme'?'plainTheme':kind
            iframeRef.current?.contentWindow?.postMessage({type:'NOVEN_SPATIAL_TOOL',id,initial,
              projectRoot,cap:starter.capId,scope:payload.scopeId},window.location.origin)
          }}/>}
      {creating && creating.scope === payload.scopeId && <DeskCreateDialog prompt={creating} t={p.t}
        {...(payload.viewMode!=='theme-room' && {presets:()=>{
          setCreating(undefined)
          showStarter({root:projectRoot,id:'choose',capId:creating.capId,col:creating.col,row:creating.row,
            ...(creating.parentId&&{parentId:creating.parentId})})
        }})}
        close={() => setCreating(current=>current===creating?undefined:current)}
        create={(action,identified)=>create(action,creating.replyText,identified)} />}
      {interactive && menu && <CanvasEntryMenu assistantAvailable={p.assistantAvailable} sessionId={p.session} board={payload} tree={visibleTree} t={p.t} frame={iframeRef.current} menu={menu}
        close={() => setMenu(undefined)} open={openFileTarget} refresh={() => { void reloadAllFromDisk() }} />}
      {link && link.root === projectRoot && link.scope === payload.scopeId && (
        <LinkPicker link={link} tree={visibleTree} board={scopeValue(activePersisted, 'noven.sp3:', link.scope)}
          layout={projectLayout} t={p.t} close={() => setLink(undefined)} />
      )}
      {!inPanel && notice}
      <iframe
        ref={iframeRef}
        className="nv-sp-frame"
        aria-busy={!showBoard}
        aria-disabled={!interactive}
        tabIndex={interactive ? 0 : -1}
        src={asset('spatial-canvas.html')}
        title={p.t('spatial.desk.title')}
      />

      {interactive && projectRoot && <DeskCommands key={projectRoot} root={projectRoot} frame={iframeRef}
        board={payload} revision={visibleTree} open={focusSticker} />}
      {showBoard && tools && projectRoot && iframeRef.current &&
        <DeskToolbar directoryId={project.directoryId} recover={({path,fileId})=>{
          if(focusRef.current || p.currentRoot()!==projectRoot)return
          const source=classifyWorkspaceFile(path)==='html' ? {id:crypto.randomUUID(),line:1,column:1} : undefined
          focusSticker(path,path.split('/').at(-1),fileId,source)
        }} tree={visibleTree} context={context} closeContext={()=>showContext(undefined)} navigate={postToScope} disabled={!interactive} state={tools} root={projectRoot} board={payload} frame={iframeRef.current}/>}
      {focus !== null && (
        <CardHost.Provider value={cardHost}><FocusPanel p={p} focus={focus}
          onSourceMode={manualSource=>{
            if(focus.kind==='doc' && !focus.sourceAt && focus===focusRef.current)setFocus({...focus,manualSource})
          }}
          projectTitle={project.title||projectRoot.split(/[\\/]/).at(-1)||projectRoot} layoutNotice={inPanel ? notice : null}
          projectRoot={projectRoot} index={workspaceIndex(visibleTree)}
          openFile={(path,title,fileId)=>spatialBridge.dispatch({kind:'openDoc',root:projectRoot,sessionId:p.session,
            path,...(title&&{title}),...(fileId&&{fileId})})} layout={layoutStatus === 'unreadable' ? {} : activePersisted}
          closeFocusAndRefresh={closeFocusAndRefresh} observeFile={observeFile}
          reloadAllFromDisk={reloadAllFromDisk} /></CardHost.Provider>
      )}

      {dialog !== null && dialog.root === projectRoot && dialog.kind !== 'import' && (
        <LazyPanelBoundary t={p.t}>
          <CreateDialog kind={dialog.kind} tree={visibleTree} folder={dialog.folder} t={p.t}
            onSubmit={req => { closeDialog(); p.submitCreate(req, dialog.root) }} onCancel={closeDialog} />
        </LazyPanelBoundary>
      )}

      {pack && pack.root === projectRoot && <ImportDialog key={pack.id} p={p} pack={pack} tree={visibleTree} />}
      <input
        ref={fileInputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0]
          const source = picker.current
          picker.current = null
          if (file && source) void p.imports.begin(file, { root: source.root, ...(source.folder && { folder: source.folder }) })
          e.target.value = ''
        }}
      />
    </div>
  )
}
