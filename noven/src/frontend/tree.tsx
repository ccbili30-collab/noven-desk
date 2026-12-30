import { useWorkLight } from './assistant/work-scene.tsx'
import type { ViewProps } from 'noven-interface'
import { workspaceIndex } from 'noven-ledger/workspace-model'
/**
 * Spatial Folder Tree (`tree.tsx`).
 *
 * 1:1 linear mirror of the real filesystem & Spatial Stage (权威契约见 `空间桌面与真实目录契约.md`):
 * - All rows keep their real names and ordering. Lines indicate placements on the current canvas.
 * - A line in a theme means the original is on a desk or has a live link in the current room.
 * - Trash at the bottom mirrors `<projectRoot>/.noven/trash/` directly (real disk move/restore/purge).
 * @module noven-shell/client/tree
 *
 * [设计意图]
 * - 需求与理想：左侧树与空间画布 1:1 映射，连线只看当前桌上有无独立入口，选中贴纸只照亮对应原件，废纸篓直接映射真实目录。
 * - 实际实现：根行合并项目入口、展开、搜索和切换；内容行同高且预留更多，废纸篓可随时接物；支持拖到画布/废纸篓与完整右键菜单。
 * - 取舍考量：低频按钮统一收进右键菜单，避免图标堆砌撑破行高；彻底移除旧卡、虚拟胶囊与 JSON 隐藏名单分支。
 * - 红线与升级条件：单行未展开图标 ≤ 3、符号先于文字、树与画布动作对称属于不可妥协红线。
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ObservableSnapshot } from 'noven-store'
import type { WorkspaceSnapshot } from './workspace-api.ts'
import type { ProjectFocus } from './canvas.tsx'
import type { CreateKind } from './creation.tsx'
import { visibleBranches } from './folder-events.ts'
import { useTreeSelection } from './useTreeSelection.ts'
import { layoutAccess } from './canvas/layout-session.ts'
import { Fold, ProjectBook, TreeEntryFace } from './ui/Navigation.tsx'
import { TreeCaption } from './ui/TreeCaption.tsx'
import { fileGlyphFor } from './ui/fileGlyph.tsx'
import {
  roomArt,
  spatialBridge,
  spatialNavState,
  type SpatialViewRef,
} from './canvas/spatial-bridge.ts'
import { localPortrait } from './canvas/spatial-media.ts'
import { findWorkspaceFiles } from './canvas/workspace-search.ts'
import type { WorkspaceIndex, WorkspaceEntry, WorkspaceFile } from 'noven-ledger/workspace-model'
import {beginLift} from './canvas/pointer-lift.ts'
import { acceptsTrash, exceedsTrashLimit, spatialPhysics } from './canvas/spatial-physics.ts'
import {removePermanently} from './canvas/permanent.ts'
import { TrashMenu, type TrashTarget } from './canvas/TrashMenu.tsx'
import { spatialTrash, useTrash } from './canvas/spatial-trash.ts'
import { WorkspaceEntryMenu, type TreeMenuTarget } from './WorkspaceEntryMenu.tsx'
import {ActionButton} from './ui/Actions.tsx'
import { glyph, Button, Tooltip } from './ui/primitives.tsx'

export interface TreeInjected {
  readonly assistantAvailable: boolean
  readonly hooks: {
    readonly tree: ObservableSnapshot<WorkspaceSnapshot | undefined>
    readonly project: ObservableSnapshot<ProjectFocus | undefined>
    readonly projectFailure: ObservableSnapshot<boolean>
  }
  readonly openDoc: (path: string, title: string, fileId?: string) => void
  readonly openCreate: (kind: CreateKind | 'project') => void
  readonly watchTree: (root: string | undefined, paths: readonly string[]) => void
  readonly refreshTree: () => void
  readonly setNodeHidden: (path: string, hidden: boolean, fileId?: string) => void
}

export type ProjectHeader = (opened:boolean,toggle:()=>void)=>React.ReactNode
type LeftTreeProps = { readonly folds: import('./assistant/ShelfTree.tsx').TreePosition; readonly renderProject?:ProjectHeader|undefined; readonly walk?: import('./assistant/tree-walk.ts').Branch|null; readonly inProject:boolean; readonly wide: boolean; readonly expandSidebar: () => void; readonly t: import('./locales.ts').ShellT } & ViewProps<TreeInjected>

function beginTreeLift(
  e: React.PointerEvent,
  ref: SpatialViewRef & { readonly filePath?: string; readonly entries?: readonly WorkspaceFile[] | undefined },
): void {
  const root = ref.root, path = ref.filePath || ref.folderPath
  if (!root || !path || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
  beginLift(e,{tree:{...ref,root,path,sourceZoneId:'tree'}})
}

interface TreeRows {
  readonly index: WorkspaceIndex<WorkspaceEntry>
  readonly openDirs: Readonly<Record<string, boolean>>
  readonly activeKey: string | null
  readonly selected: Readonly<Record<string, WorkspaceFile>>
  readonly selectedFiles: readonly WorkspaceFile[]
  readonly choose: (event:React.MouseEvent,entry:WorkspaceEntry) => boolean
  readonly onToggle: (path: string) => void
  readonly projectRoot: string | undefined
  readonly session: string | undefined
  readonly onOpenDoc: (path: string, title: string) => void
  readonly onContext: (event:React.MouseEvent,row:WorkspaceEntry) => void
  readonly menuPath:string | undefined
  readonly linked: ReadonlyMap<string, string> | undefined
  readonly pickedPath: string | undefined
}

function hasLine(row: WorkspaceEntry, tree: TreeRows): boolean {
  return !!(row.fileId && tree.linked?.get(row.path) === row.fileId)
}

// Explicit navigation may reveal a branch. Picking a sticker never changes the user's folds or multi-selection.
function openBranch(before: Record<string, boolean>, path: string, includeSelf: boolean) {
  const parts = path.split('/')
  let next = before
  for (let n = 1; n <= parts.length - (includeSelf ? 0 : 1); n++) {
    const key = parts.slice(0, n).join('/')
    if (before[key] !== true) next = { ...next, [key]: true }
  }
  return next
}

function TreeMore({row, tree}:{row:WorkspaceEntry;tree:TreeRows}){
  return <ActionButton hit={24} action="more" className="nv-stree-act" aria-haspopup="menu"
    aria-expanded={tree.menuPath===row.path} onClick={e=>tree.onContext(e,row)}/>
}

function FileTreeNode({ row, tree }: { row: WorkspaceEntry; tree: TreeRows }) {
  const { selected, activeKey, onContext, projectRoot, choose, onOpenDoc } = tree
  const connected = hasLine(row, tree)
  const fileSel = Object.hasOwn(selected, row.path)
  const filePaths = fileSel ? tree.selectedFiles : undefined
  const rowEl = (
    <div
      className={`nv-stree-row ${connected ? 'nv-stree-leaf' : 'nv-stree-aux-item'}${fileSel ? ' is-selected' : ''}${activeKey === `file:${row.path}` ? ' is-active' : ''}`}
      data-entry-path={row.path} data-entry-id={row.fileId} data-work={useWorkLight(row.path)}
      data-canvas-match={tree.pickedPath === row.path ? 'item' : undefined}
      onContextMenu={e => onContext(e,row)}
    >
      <Button variant="plain"
        className="nv-stree-main"
        title={row.path} aria-label={row.title} aria-pressed={fileSel} aria-current={activeKey === `file:${row.path}`?'page':undefined}
        onPointerDown={e => beginTreeLift(e, {
          root: projectRoot, id: `tree:file:${row.path}`,
          label: row.title,
          filePath: row.path, fileId: row.fileId,
          entries: filePaths,
        })}
        onClick={(e) => {
          if(choose(e,row))return
          onOpenDoc(row.path, row.title)
        }}
      >
        <TreeEntryFace name={row.title} path={row.path} selected={fileSel} />
      </Button>
      <TreeMore row={row} tree={tree}/>
    </div>
  )
  return <div className={connected ? 'nv-stree-node' : undefined} data-connected={connected}>{rowEl}</div>
}

function FolderTreeNode({ node, tree }: { node: WorkspaceEntry; tree: TreeRows }) {
  const { index, openDirs, activeKey, selected, choose, onToggle, projectRoot, session, onContext } = tree
  const isOpen = openDirs[node.path] === true
  const { fileId } = node
  const nodeEntry = { path: node.path, ...(fileId && { fileId }) }
  const connected = hasLine(node, tree)
  const children = index.contents(node.path)
  const hasKids = children.length > 0
  const files = children.filter(entry => !entry.dir)
  const sortedDirs = children.filter(entry => entry.dir)
  const isSel = Object.hasOwn(selected, node.path)
  const selPaths = isSel ? tree.selectedFiles : undefined

  return (
    <div className={connected ? 'nv-stree-node' : undefined} data-connected={connected}>
      <div
        className={`nv-stree-row nv-stree-spoke${isSel ? ' is-selected' : ''}${activeKey === `dir:${node.path}` ? ' is-active' : ''}`}
        data-entry-path={node.path} data-entry-id={node.fileId} data-work={useWorkLight(node.path,!isOpen)}
        data-canvas-match={tree.pickedPath === node.path ? 'item' : !isOpen && tree.pickedPath?.startsWith(node.path + '/') ? 'inside' : undefined}
        onContextMenu={e => onContext(e,node)}
      >
        {hasKids && <Fold open={isOpen} toggle={()=>onToggle(node.path)}/>}
        <Button variant="plain"
          className="nv-stree-main" aria-pressed={isSel} title={node.path} aria-label={node.title}
          aria-current={activeKey === `dir:${node.path}`?'page':undefined}
          onPointerDown={e => beginTreeLift(e, {
            root: projectRoot, id: `tree:dir:${node.path}`,
            label: node.title,
            folderPath: node.path, fileId: nodeEntry.fileId,
            entries: selPaths,
          })}
          onClick={(e) => {
            if(choose(e,node))return
            if (!isOpen && hasKids) onToggle(node.path)
            if (projectRoot) spatialBridge.dispatch({ root: projectRoot, sessionId: session, kind: 'drillDownFolder', folderPath: node.path, fileId })
          }}
        >
          <TreeEntryFace name={node.title} selected={isSel}
            folder={index.isTheme(node.path) ? 'theme' : isOpen && hasKids ? 'folioOpen' : 'folio'} />
        </Button>
        <TreeMore row={node} tree={tree}/>
      </div>
      {isOpen && hasKids && (
        <div className="nv-stree-children">
          {sortedDirs.map(sub => <FolderTreeNode key={sub.path} node={sub} tree={tree} />)}
          {files.map(row => <FileTreeNode key={row.path} row={row} tree={tree} />)}
        </div>
      )}
    </div>
  )
}

/**
 * The file tree mirrors the inventory, independently of the presentation on each canvas.
 */
export function LeftContentTree(p: LeftTreeProps) {
  const project = p.useProject(v => v)
  const projectFailure = p.useProjectFailure(v => v)
  const incomingTree = p.useTree(v => v)
  const {root:ownRootOpen,dirs:ownDirs,setRootOpen,setOpenDirs}=p.folds
  const [trashOpen, setTrashOpen] = useState(false)
  const [discarded, showTrashMenu]=useState<TrashTarget>()
  const [hiddenOpen, setHiddenOpen] = useState(false)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [ownSearch, setSearchOpen] = useState(false)
  const [ownQuery, setSearchQuery] = useState('')
  const rootOpen=!!p.walk || ownRootOpen
  const guidedDirs=p.walk?.dirs
  const openDirs=useMemo(()=>guidedDirs?{...ownDirs,...guidedDirs}:ownDirs,[ownDirs,guidedDirs])
  const searchOpen=!p.walk && ownSearch
  const searchQuery=p.walk?'':ownQuery
  const searchTrigger=useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const treeScroll = useRef<HTMLDivElement>(null)
  const [ctxMenu, setCtxMenu] = useState<TreeMenuTarget | null>(null)
  const [trashDropHot, setTrashDropHot] = useState(false)
  const trashZoneRef = useRef<HTMLDivElement | null>(null)

  useEffect(()=>{
    if(!p.wide){setSearchOpen(false);setSearchQuery('');setCtxMenu(null)}
  },[p.wide])
  const projectRoot = project?.root
  const placementLocked = useSyncExternalStore(layoutAccess.subscribe, () => layoutAccess.locked(projectRoot, project?.workspaceId))
  const tree = !incomingTree?.scope || incomingTree.scope === projectRoot ? incomingTree : undefined
  const projectRootRef = useRef(projectRoot)
  projectRootRef.current = projectRoot

  const {items:trashedItems,failed:trashFailed}=useTrash(projectRoot)
  const disposable = trashedItems.filter(item => !item.recoverOnly)
  const navSnapshot = useSyncExternalStore(
    fn => spatialNavState.subscribe(fn),
    () => spatialNavState.get(projectRoot, project?.sessionId),
  )
  const [revealed,reveal] = useState<string>()
  const ownKey = !p.inProject ? null : revealed ?? navSnapshot?.activeKey ?? activeKey
  useEffect(()=>reveal(undefined),[projectRoot,navSnapshot?.activeKey,navSnapshot?.pickedPath])
  const index = workspaceIndex(tree)
  const target=p.walk?.fileId && index.byPath.get(p.walk.path)?.fileId===p.walk.fileId ? p.walk.path : undefined
  const effectiveActiveKey=target?(index.byPath.get(target)?.dir?'dir:':'file:')+target:ownKey
  const picked = p.inProject && !p.walk && !revealed && navSnapshot?.pickedPath ? index.byPath.get(navSnapshot.pickedPath) : undefined
  const pickedPath = picked?.fileId && navSnapshot?.linked?.get(picked.path) === picked.fileId ? picked.path : undefined
  const currentFolder = navSnapshot?.activeCapId.startsWith('dir-') ? navSnapshot.activeCapId.slice(4) : undefined
  const watch = p.watchTree
  useEffect(() => {
    const folders = rootOpen && p.wide && !searchOpen ? visibleBranches(openDirs) : []
    watch(projectRoot, folders.filter(path => index.byPath.get(path)?.dir))
  }, [openDirs, rootOpen, p.wide, searchOpen, projectRoot, index, watch])
  useEffect(() => () => watch(undefined, []), [watch])
  const {selected,clearSelect,choose,collapse}=useTreeSelection(index)
  useEffect(() => {
    setCtxMenu(null)
    clearSelect()
    setActiveKey(null)
    setSearchOpen(false)
    setSearchQuery('')
    setHiddenOpen(false)
    setTrashOpen(false)
  }, [projectRoot])

  // Restoring a folder prepares its branch without toggling the user's disclosure.
  const shownRoot=navSnapshot?.root
  const priorRoot=useRef<string | undefined>(undefined)
  useEffect(() => {
    const navigating=shownRoot && shownRoot===priorRoot.current
    priorRoot.current=shownRoot
    if (!currentFolder) return
    if (navigating) setRootOpen(true)
    setOpenDirs(before => openBranch(before, currentFolder, true))
  }, [shownRoot, currentFolder])
  useEffect(() => {
    if (p.wide && pickedPath) treeScroll.current?.querySelector('[data-canvas-match]')?.scrollIntoView({ block: 'nearest' })
  }, [pickedPath, p.wide])

  useEffect(()=>{
    const open=()=>setRootOpen(true)
    window.addEventListener('noven:show-tree',open)
    return ()=>window.removeEventListener('noven:show-tree',open)
  },[])
  // Register Garbage Can #1 (Left Tree 废纸篓) as a global DropZone backed by `.noven/trash/`.
  useEffect(() => spatialPhysics.registerDropZone({
    id: 'tree-trash',
    visibleAt:(x,y)=>!!trashZoneRef.current?.contains(document.elementFromPoint(x,y)),
    kind: 'trash',
    fieldRadius: 64,
    inhaleMargin: 0,
    getRect: () => trashZoneRef.current?.getBoundingClientRect() ?? null,
    accepts: entity => !spatialTrash.snapshot(projectRootRef.current).failed && acceptsTrash(projectRootRef.current, entity),
    onFieldUpdate: (entity, hit) => {
      setTrashDropHot(Boolean(hit?.inhaled) && !exceedsTrashLimit(entity))
      if(hit?.inhaled)return p.t('spatial.trash.discard')
    },
    onDrop: (entity) => {
      if (spatialTrash.snapshot(projectRootRef.current).failed || !acceptsTrash(projectRootRef.current, entity)) return false
      if (exceedsTrashLimit(entity)) return false
      // 真实回收后由目录清单移除已离开的原件。失败和等待期间新选的行都保留。
      void spatialTrash.discardEntity(entity)
      return true
    },
  }), [])

  useEffect(() => {
    const onToggleSearch = (event:Event): void => {
      clearSelect()
      p.expandSidebar()
      setSearchOpen((prev) => {
        const next = (event as CustomEvent).detail==='focus'||!prev
        if (next) requestAnimationFrame(() => searchInputRef.current?.focus())
        else setSearchQuery('')
        return next
      })
    }
    const key=(event:KeyboardEvent)=>{
      if(!(event.metaKey||event.ctrlKey)||event.altKey||event.key.toLowerCase()!=='k'||event.defaultPrevented||event.isComposing||document.querySelector('[aria-modal="true"]'))return
      event.preventDefault()
      onToggleSearch(new CustomEvent('search',{detail:'focus'}))
    }
    window.addEventListener('noven:tree-search-toggle', onToggleSearch)
    window.addEventListener('keydown',key)
    return () => {
      window.removeEventListener('noven:tree-search-toggle', onToggleSearch)
      window.removeEventListener('keydown',key)
    }
  }, [])

  useEffect(() => spatialBridge.subscribe((event) => {
    if (event.root !== projectRootRef.current || (event.kind !== 'relocated' && event.sessionId !== undefined && event.sessionId !== project?.sessionId)) return
    if(['openDoc','drillDownFolder','popToRoot','closeFocus','openReference'].includes(event.kind))reveal(undefined)
    if(event.kind==='revealTrash'){
      p.expandSidebar()
      setSearchOpen(false)
      setTrashOpen(true)
      requestAnimationFrame(()=>{
        if(event.root!==projectRootRef.current)return
        const row=trashZoneRef.current?.querySelector<HTMLElement>('[data-trash-entry="'+CSS.escape(event.id)+'"]')
        row?.scrollIntoView({block:'nearest'})
        row?.focus({preventScroll:true})
      })
    }else if (event.kind === 'revealEntry') {
      p.expandSidebar()
      setOpenDirs(before => openBranch(before, event.path, false))
      setRootOpen(true)
      setSearchOpen(false)
      setSearchQuery('')
      reveal((index.byPath.get(event.path)?.dir ? 'dir:' : 'file:') + event.path)
      requestAnimationFrame(() => {
        if (event.root !== projectRootRef.current) return
        const element = document.querySelector<HTMLElement>('.nv-stree [data-entry-path="' + CSS.escape(event.path) + '"] .nv-stree-main')
        element?.scrollIntoView({ block: 'nearest' })
        if (!event.keepFocus) element?.focus({ preventScroll: true })
      })
    } else if (event.kind === 'openDoc') setActiveKey(`file:${event.path}`)
    else if (event.kind === 'drillDownFolder') setActiveKey(`dir:${event.folderPath}`)
    else if (event.kind === 'popToRoot' || event.kind === 'closeFocus') setActiveKey(null)
  }), [index, project?.sessionId])

  const onContext=(e:React.MouseEvent,row:WorkspaceEntry):void=>{
    e.preventDefault()
    e.stopPropagation()
    const anchor=e.type==='click'?e.currentTarget as HTMLElement:undefined
    setCtxMenu(previous=>anchor&&previous?.anchor===anchor?null:{
      fileId:row.fileId,kind:row.dir?'dir':'file',anchor,x:e.clientX,y:e.clientY,path:row.path,title:row.title
    })
  }
  const toggleDir = (path: string): void => {
    if(openDirs[path]) collapse(path)
    setOpenDirs(cur => ({ ...cur, [path]: !cur[path] }))
  }
  const openTreeDoc = (path: string, title: string): void => {
    setActiveKey(`file:${path}`)
    p.openDoc(path, title, index.byPath.get(path)?.fileId)
  }

  const projectName = project?.title || project?.root?.split('/').filter(Boolean).pop() || p.t('spatial.workspace')
  const atHome = p.inProject && (!effectiveActiveKey || effectiveActiveKey === 'project-home')
  const rows: TreeRows = {
    index, openDirs, activeKey: effectiveActiveKey, selected, selectedFiles:Object.values(selected), choose,
    onToggle: toggleDir, projectRoot, session: project?.sessionId, onOpenDoc: openTreeDoc, onContext, menuPath:ctxMenu?.path, linked: navSnapshot?.linked, pickedPath,
  }
  const root = useMemo(() => index.contents(''), [index])
  const rootFolders = useMemo(() => root.filter(row => row.dir), [root])
  const hiddenNodes = index.hidden
  const searchResults = useMemo(() => findWorkspaceFiles(searchQuery, projectRoot, index.visible, 60,true),
    [searchQuery, projectRoot, index.visible])

  const railThemes = useMemo(() => {
    return rootFolders
      .filter(node => index.isTheme(node.path))
      .map(node => {
        const meta = node.theme
        const label = meta?.title?.trim() || node.title
        const portrait = roomArt(node, 'avatar', navSnapshot?.layout)
        const safeAvatar = localPortrait(portrait, projectRoot)
        return { path: node.path, label, glyphText: Array.from(label)[0] ?? '?', avatar: safeAvatar }
      })
  }, [navSnapshot?.layout, projectRoot, rootFolders, index])

  if (!project && projectFailure) {
    return <div className="nv-stree">
      <ActionButton action="retry" caption={p.wide?p.t('tree.retry'):undefined} onClick={p.refreshTree}/>
    </div>
  }
  if (!project) return null
  if (!p.wide) {
    return (
      <div className="nv-stree nv-stree-rail">
        <div className="nv-stree-rail-list">
          {railThemes.map((theme) => {
            const active = effectiveActiveKey === `dir:${theme.path}` || (effectiveActiveKey?.startsWith(`dir:${theme.path}/`) ?? false)
            return (
              <Tooltip key={theme.path} label={theme.label} side="right" portal>
                <Button variant="plain"
                  className={`nv-stree-rail-theme${theme.avatar ? ' has-avatar' : ''}${active ? ' is-active' : ''}`}
                  aria-label={theme.label}
                  onClick={() => {
                    clearSelect()
                    if (projectRoot) spatialBridge.dispatch({ root: projectRoot, sessionId: project?.sessionId, kind: 'drillDownFolder',
                      folderPath: theme.path, fileId: index.byPath.get(theme.path)?.fileId })
                  }}
                >
                  {theme.avatar ? <img src={theme.avatar} alt="" draggable={false} /> : theme.glyphText}
                </Button>
              </Tooltip>
            )
          })}
        </div>
        <div className="nv-stree-rail-foot">
          <div ref={trashZoneRef} className={`nv-stree-trash-zone${trashDropHot ? ' is-drop-hot' : ''}`}>
            <ActionButton action={trashFailed?'retry':'trash'} label={p.t(trashFailed?'spatial.trash.retry':'spatial.trash')} hit={36} className="nv-stree-rail-btn"
              onClick={()=>{if(trashFailed)return void spatialTrash.refresh(projectRoot);setTrashOpen(true);setSearchOpen(false);setSearchQuery('');p.expandSidebar()}}>
              {trashedItems.length>0&&<span className="nv-stree-rail-badge">{trashedItems.length}</span>}
            </ActionButton>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="nv-stree" data-folded={!rootOpen&&!searchOpen&&!trashOpen||undefined}>
      {p.renderProject&&!searchOpen ? p.renderProject(rootOpen,()=>{if(rootOpen)clearSelect();setRootOpen(!rootOpen)}) :
      <div data-canvas-match={!rootOpen && pickedPath && !searchQuery ? 'inside' : undefined}
        className={`nv-stree-root-row nv-project-row${atHome ? ' is-active' : ''}`}>
        {searchOpen ? (
        <div className="nv-stree-search">

          <input
            ref={searchInputRef}
            type="text"
            className="nv-stree-search-in"
            value={searchQuery}
            placeholder={p.t('spatial.tree.searchPlaceholder')}
            aria-label={p.t('spatial.tree.searchPlaceholder')}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                e.stopPropagation();searchTrigger.current?.focus()
                setSearchQuery('')
                setSearchOpen(false)
              }
            }}
          />
        </div>
        ) : (
        <ProjectBook name={projectName} current={atHome}
          onClick={()=>{
            clearSelect()
            if(projectRoot)spatialBridge.dispatch({root:projectRoot,sessionId:project?.sessionId,kind:'popToRoot'})
          }} />
        )}
        {!searchOpen && <Fold open={rootOpen} toggle={()=>{if(rootOpen)clearSelect();setRootOpen(!rootOpen)}}/>}
        <ActionButton className="nv-tree-search-trigger" ref={searchTrigger} action={searchOpen?'clear':'searchTree'} hit={24} aria-pressed={searchOpen}
          onClick={()=>window.dispatchEvent(new Event('noven:tree-search-toggle'))}/>
      </div>}
      <div className="nv-stree-scroll" ref={treeScroll} data-project-root={projectRoot}>
        {searchResults ? (
          <div className="nv-stree-aux-wrap" style={{ marginTop: 2 }}>
            {searchResults.map((file) => {
              const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : ''
              return (
                <div key={file.path} data-entry-path={file.path} data-entry-id={file.fileId}
                  data-canvas-match={pickedPath === file.path ? 'item' : undefined} onContextMenu={e=>onContext(e,file)} className={`nv-stree-row nv-stree-aux-item${effectiveActiveKey === (file.dir ? `dir:${file.path}` : `file:${file.path}`) ? ' is-active' : ''}`}>
                  <Button variant="plain"
                    className="nv-stree-main"
                    title={file.path}
                    onPointerDown={e=>beginTreeLift(e,{root:projectRoot,id:'tree:search:'+file.path,label:file.title,fileId:file.fileId,
                      ...(file.dir?{folderPath:file.path}:{filePath:file.path})})}
                    onClick={()=>{
                      if(!file.dir) return openTreeDoc(file.path,file.title)
                      if(projectRoot)spatialBridge.dispatch({root:projectRoot,sessionId:project?.sessionId,kind:'drillDownFolder',folderPath:file.path,fileId:file.fileId})
                    }}
                  >
                    <span className="nv-stree-ic">{file.dir?glyph(index.isTheme(file.path)?'theme':'folio'):fileGlyphFor(file.path)}</span>
                    <span className="nv-stree-lbl">
                      {file.title}
                      {dir ? <span className="nv-stree-search-sub"> · {dir}</span> : null}
                    </span>
                  </Button>
                  <TreeMore row={file} tree={rows}/>
                </div>
              )
            })}
            {searchResults.length === 0 && (
              <div className="nv-stree-search-empty">{p.t('spatial.tree.searchEmpty')}</div>
            )}
          </div>
        ) : (
          <>
            {rootOpen && root.length > 0 && (
              <div className="nv-stree-trunk" onKeyDown={event=>{
                if(event.key==='Escape'&&Object.keys(selected).length&&!event.defaultPrevented){
                  event.stopPropagation()
                  clearSelect()
                }
              }}>
                {root.map(node => node.dir ? <FolderTreeNode key={node.path} node={node} tree={rows} />
                  : <FileTreeNode key={node.path} row={node} tree={rows} />)}
              </div>
            )}

            {hiddenNodes.length > 0 && (
              <div className="nv-stree-aux-wrap" style={{ marginTop: 8, opacity: 0.72 }}>
                <div className="nv-stree-row nv-stree-aux-head">
                  <Fold open={hiddenOpen} toggle={()=>setHiddenOpen(v=>!v)}/>
                  <Button variant="plain" className="nv-stree-main" onClick={() => setHiddenOpen(v => !v)}>
                    <span className="nv-stree-ic">{glyph("layers")}</span>
                    <span className="nv-stree-lbl">{p.t('spatial.tree.hiddenGroup')} ({hiddenNodes.length})</span>
                  </Button>

                </div>
                {hiddenOpen && (
                  <div className="nv-stree-aux-list">
                    {hiddenNodes.map(item => (
                      <div key={item.path} className="nv-stree-row nv-stree-aux-item">
                        <span className="nv-stree-main" title={item.path}>
                          <TreeEntryFace name={item.title} path={item.path} folder={item.dir ? 'folio' : undefined} />
                        </span>
                        <ActionButton action="unhide" hit={24} className="nv-stree-act" disabled={placementLocked} onClick={() => p.setNodeHidden(item.path, false, item.fileId)}/>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          </>
        )}
      </div>

            <div ref={trashZoneRef} className={`nv-stree-trash-zone${trashDropHot ? ' is-drop-hot' : ''}`}>
              <div className="nv-stree-root-row" style={{ marginTop: 8 }}>
                <Button variant="plain"
                  className="nv-stree-root-main" aria-expanded={trashOpen}
                  onClick={() => trashFailed ? void spatialTrash.refresh(projectRoot) : setTrashOpen(v => !v)}
                >
                  <span className="nv-stree-root-ic">{glyph(trashFailed?'alert':'trash')}</span>
                  <span className="nv-stree-root-lbl">{p.t(trashFailed?'spatial.trash.unavailable':'spatial.trash')}{trashedItems.length > 0 ? ` (${trashedItems.length})` : ''}</span>
                </Button>
                {trashFailed && <ActionButton action="retry" label={p.t('spatial.trash.retry')} hit={24}
                  onClick={()=>void spatialTrash.refresh(projectRoot)}/>}
                {disposable.length > 0 && (
                  <ActionButton action="empty" hit={24} className="nv-stree-act" onClick={() => { void removePermanently(p.t,projectRoot,disposable.map(item=>item.id)) }}/>
                )}

              </div>
              {trashOpen && trashedItems.length > 0 && (
                <div className="nv-stree-trunk">
                  {trashedItems.map(item => (
                    <div key={item.id} className="nv-stree-node">
                      <div className="nv-stree-row nv-stree-leaf">
                        <span className="nv-stree-main" tabIndex={-1} data-trash-entry={item.id} title={item.web?item.name:item.originPath}
                          onContextMenu={event=>{
                            event.preventDefault()
                            showTrashMenu({id:item.id,node:event.currentTarget})
                          }}
                          onDoubleClick={() => { void spatialTrash.restore(projectRoot, item.id) }}>
                          <span className="nv-stree-ic">
                            {item.isDir ? glyph('folio') : item.web ? glyph('globe') : fileGlyphFor(item.originPath)}
                          </span>
                          <TreeCaption name={item.name} folder={!!item.isDir}/>
                        </span>
                        <ActionButton action="restore" hit={24} className="nv-stree-act"
                          label={p.t('spatial.trash.restore')+' '+item.name}
                          onClick={()=>{void spatialTrash.restore(projectRoot,item.id)}}/>
                        <ActionButton action="more" hit={24} className="nv-stree-act" aria-haspopup="menu"
                          aria-expanded={discarded?.id===item.id}
                          onClick={event=>showTrashMenu({id:item.id,node:event.currentTarget})}/>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
      {discarded && trashOpen && projectRoot && <TrashMenu root={projectRoot} t={p.t}
        target={discarded} close={()=>showTrashMenu(undefined)}/>}
      {ctxMenu && projectRoot && index.byPath.has(ctxMenu.path) && (
        <WorkspaceEntryMenu assistantAvailable={p.assistantAvailable} sessionId={project?.sessionId} target={ctxMenu} index={index} root={projectRoot} t={p.t} close={() => setCtxMenu(null)}
          open={openTreeDoc} refresh={p.refreshTree} hide={p.setNodeHidden} placementLocked={placementLocked} />
      )}
    </div>
  )
}
