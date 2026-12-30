import { classifyWorkspaceFile, isTextEditableKind } from 'noven-ledger/workspace-board'
import { projectLayoutPath } from 'noven-ledger/workspace-model'
import { chatScope, openChatKey, saved, stash } from './assistant/memory.ts'
import type { DocumentReceipt, EngineeringActivity } from 'noven-protocol'
import { client as engineering } from './engineering/api.ts'
import { folderEvents, type OpenBranches } from './folder-events.ts'
import { requestProjectDocument, workspaceFrameUrl, type DocumentOwner } from 'noven-ledger/document-client'
import { createGalleryState, createWorkbenchApi } from 'noven-workbench/client'
import { zh as galleryZh, en as galleryEn } from 'noven-workbench/locales'
import { createSnapshotStore, shallowEqual } from 'noven-store'
import { createCanvasStore, docKey, type CanvasInjected, type DocEntry, type ProjectFocus } from './canvas.tsx'
import { EMPTY_AI_EDITS } from './ai-edits.ts'
import { bindWorkspaceCache, workspaceIssue, folderOp, workspaceSource } from './workspace-api.ts'
import { readCachedWorkspace, writeCachedWorkspace, forgetCachedWorkspace } from './workspace-cache.ts'
import { createNovenWorkbenchStore } from './workbench.ts'
import { createProjectDoc } from './create-note.ts'
import { capturePanelGhost } from './panel-ghost.ts'
import type { CreateRequest } from './creation.tsx'
import { createImports } from './canvas/imports.ts'
import { spatialBridge } from './canvas/spatial-bridge.ts'
import { createDeskSources } from './canvas/desk-context.ts'
import { spatialTrash } from './canvas/spatial-trash.ts'
import { forgetWorkPositions } from './canvas/return-to-work.ts'
import { forgetWorkspaceSearch } from './canvas/workspace-search.ts'
import { keyedCache } from './ui/keyed-cache.ts'
import { notifyUndo } from './ui/interact.tsx'
import { projectOp, projectsCatalog, projectIssue, type ProjectRow } from './projects-api.ts'
import { fmt, type ShellT } from './locales.ts'
import type { TreeInjected } from './tree.tsx'

const KEY = 'noven.focus.v1'
function remembered(): Partial<ProjectFocus> | undefined {
  try {
    const last = JSON.parse(saved(KEY) || 'null')
    if (last && typeof last.root === 'string') return last
  } catch { /* A private window can still open any project. */ }
  return undefined
}

interface DeskOptions {
  readonly studioNotice?: ((channel?:string)=>boolean) | undefined
  readonly studioEdits?: ReturnType<typeof createSnapshotStore<typeof EMPTY_AI_EDITS>> | undefined
  readonly t: ShellT
  readonly hasAssistant: () => boolean
  readonly pick: () => Promise<string | undefined>
  readonly showCanvas: () => void
  readonly firstRun: boolean
  readonly arrive?: (row: ProjectRow, current: () => string | undefined) => void
  readonly setAuxiliaryCollapsed: (closed: boolean) => void
}

/**
 * [设计意图] 每个窗口唯一的当前项目来自诺文登记，切换时保留旧项目的草稿和排版。
 * 对话按用户操作附加，项目的读取、编辑和预览只向原件所属的项目发请求。
 */
export function createDesk({ arrive, studioEdits, studioNotice, t, pick, showCanvas, firstRun, hasAssistant, setAuxiliaryCollapsed }: DeskOptions) {
  const projects = projectsCatalog()
  const projectFocus = createSnapshotStore<ProjectFocus | undefined>(undefined)
  const owner = createSnapshotStore<DocumentOwner | undefined>(undefined)
  const canvasInstance = createCanvasStore().create()
  const preferences = createNovenWorkbenchStore().create()
  const desks = createDeskSources()
  // The submitted view remains project-owned. Only live capture follows the current conversation.
  const conversation = createSnapshotStore<{ root: string; id: string } | undefined>(undefined)
  const currentRoot = () => projectFocus.getSnapshot()?.root
  const fileSource = workspaceSource(() => {
    const root = currentRoot()
    return root ? { scope: root, root } : undefined
  })
  bindWorkspaceCache({ read: readCachedWorkspace, write: writeCachedWorkspace })
  let opening = 0
  const supersedeOpening = () => { opening++ }
  const choose = (project: ProjectRow | undefined, sessionId?: string) => {
    const next = project && { root: project.root, directoryId:project.directoryId, workspaceId: project.id ?? project.root, title: project.title, sessionId }
    if (shallowEqual(next, projectFocus.getSnapshot())) return
    const changed = currentRoot() !== next?.root
    if (changed || sessionId !== projectFocus.getSnapshot()?.sessionId) supersedeOpening()
    projectFocus.set(next)
    if (changed) {
      owner.set(next && { root: next.root })
      fileSource.refresh()
    }
    if (!next) return
    try {
      stash(KEY, JSON.stringify(next))
    } catch { /* A private window retains in-memory focus. */ }
  }
  // Project navigation uses the same save and media barrier as closing the foreground editor.
  const pendingEditor: CanvasInjected['pendingEditor'] = { current: null }
  const finishEditor = async () => {
    const flush = pendingEditor.current
    if (flush && (!await flush() || flush !== pendingEditor.current)) throw new Error('pendingEditor')
  }
  // A delayed registration still belongs in the list. It has no right to leave
  // another editor, even if the user visited a second project and came back.
  const startOpening = () => {
    const request = ++opening
    const editor = pendingEditor.current
    return () => request === opening && editor === pendingEditor.current
  }
  const receive = async (row: ProjectRow, current: () => boolean, accept?: (row: ProjectRow) => boolean) => {
    try {
      if (current() && pendingEditor.current) await finishEditor()
      if (!current() || (accept && !accept(row))) return
      if (!row.missing) arrive?.(row, currentRoot)
      open(row)
      return row.root
    } finally {
      if (currentRoot() !== row.root) projects.refresh()
    }
  }
  const open = (row: ProjectRow) => {
    if (row.missing) return
    if (!currentRoot()) capturePanelGhost()
    choose(row)
    const registered = projects.getSnapshot().includes(row)
    if (!registered) projects.include(row)
    projects.refresh(!registered)
    showCanvas()
  }
  const sync = () => {
    const available = projects.getSnapshot().filter(row => !row.missing)
    if (firstRun && !projectFocus.getSnapshot()) return
    const previous = projectFocus.getSnapshot() ?? remembered()
    const resume = !projectFocus.getSnapshot() && saved(openChatKey)
    const reopened = resume && available.find(row=>chatScope(row)===resume)
    const project = (reopened || undefined) ?? available.find(row => row.root === previous?.root
      && (!previous?.workspaceId || !row.id || row.id === previous.workspaceId))
      ?? available.find(row => row.misc) ?? available[0]
    choose(project, project && project.root === currentRoot() ? projectFocus.getSnapshot()?.sessionId : undefined)
    if(reopened) setAuxiliaryCollapsed(false)
  }
  const pickProject = async (selected?: string, accept?: (row: ProjectRow) => boolean, directoryId?: string, title?: string) => {
    const current = startOpening()
    const root = selected ?? await pick()
    if (!root || !current()) return
    await finishEditor()
    if (!current()) return
    const row = await projectOp({ op: 'register', root, ...(directoryId !== undefined && {directoryId}), ...(title && {title}) })
    return row && receive(row, current, accept)
  }
  const knownFolder=(path:string)=>projects.getSnapshot().find(row=>row.root===path&&!row.missing)
  const openCheckout=async (tree:import('noven-protocol').Checkout,ownerRoot:string)=>{
    const parent=projectFocus.getSnapshot()
    if(!parent||parent.root!==ownerRoot||tree.missing||tree.kind==='project')return
    const root=currentRoot()
    const registered=knownFolder(tree.path)
    const child=tree.kind==='managed'
    const expected=child?tree.id:registered?.directoryId
    if(registered?.directoryId&&expected!==registered.directoryId)throw new Error('stale')
    return pickProject(tree.path,row=>{
      if(currentRoot()!==root||row.root!==tree.path||(expected&&expected!==row.directoryId))return false
      if(child&&parent.directoryId&&row.directoryId){
        stash('noven.shelf.parent.'+row.directoryId,parent.directoryId)
      }
      return true
    },expected,registered?.title||(child?tree.branch:undefined))
  }
  const openProjectFolder = async () => {
    try { await pickProject() }
    catch (error) { notifyUndo({ text: projectIssue(t, error) }) }
  }
  const imports = createImports(({ root }, items) => {
    fileSource.refresh()
    const item = items[0]
    if (!item?.fileId || item.type === 'folder') {
      if (items[0] && currentRoot() === root) notifyUndo({ text: fmt(t, 'import.done', { path: items[0].path }) })
      return
    }
    if (currentRoot() !== root) return
    canvasInstance.actions.setFocus(root, { kind: 'doc', path: item.path, fileId: item.fileId, title: item.name })
  })


  /** Removing a sidebar mount leaves all conversations and original files intact. */
  const leaveProject = (root: string): void => {
    if (currentRoot() === root) choose(projects.getSnapshot().find(item => item.misc && !item.missing))
    spatialTrash.forgetRoot(root)
    fileSource.forget(root)
    forgetCachedWorkspace(root)
    forgetWorkspaceSearch(root)
    forgetWorkPositions(root)
    projects.refresh()
  }

  const removeLibraryFromSidebar = async (root: string): Promise<void> => {
    if (currentRoot() === root) await finishEditor()
    await projectOp({ op: 'unregister', root })
    leaveProject(root)
  }

  const trashProject = async (root: string, directoryId: string): Promise<void> => {
    if (currentRoot() === root) await finishEditor()
    await projectOp({ op: 'trash', root, directoryId })
    leaveProject(root)
  }

  type Original = {content:string;fileId?:string;version?:{revision:string;changedAt:number}}
  const readDocument = async (owner: DocumentOwner, path: string): Promise<Original | undefined> => {
    const response = await requestProjectDocument(document.baseURI, owner, path)
    // Only an explicit no-content reply confirms an absent layout. A missing
    // project or an incomplete response must never become the base of a retry.
    if (response.status === 204 || (response.status === 404 && path !== projectLayoutPath)) return undefined
    if (!response.ok) throw new Error(`Document read failed (${response.status})`)
    const doc = await response.json() as Original
    if (typeof doc?.content !== 'string') throw new Error('Incomplete document read')
    return doc
  }
  const readDoc = async (owner: DocumentOwner, path: string) => (await readDocument(owner, path))?.content

  const readProjectAsset = async (owner: DocumentOwner, assetPath: string, base?: string): Promise<Blob | null> => {
    const response = await fetch(workspaceFrameUrl(owner, assetPath, { base })).catch(() => undefined)
    return response?.ok === true ? response.blob() : null
  }

  const saveDoc = async (owner: DocumentOwner, path: string, content: string, base: string | null, fileId?: string, placement?: import('./canvas/layout-session.ts').Placement): Promise<'ok' | 'conflict' | 'error'> => {
    const response = await requestProjectDocument(document.baseURI, owner, path, {
      content, base, ...(fileId && { fileId }), ...(placement && { placement: placement.id }),
    }, placement?.signal).catch(() => undefined)
    if (response === undefined) return 'error'
    if (response.status === 409) return 'conflict'
    if (!response.ok) return 'error'
    // 保存成功后推进温层的 base：否则下一次防抖保存仍拿旧 base，必然再次 409。
    const saved = await response.json().catch(() => undefined) as DocumentReceipt | undefined
    if (saved?.ok !== true || !Number.isSafeInteger(saved.bytes) || saved.bytes < 0) return 'error'
    if (!placement?.signal.aborted) docCache.put(docKey(owner, path), { state: 'ready', content, ...(saved.fileId && { fileId: saved.fileId }) })
    return 'ok'
  }


  // 仅缓存已查看的文稿。目录由项目树统一读取和刷新。
  const docCache = keyedCache<DocEntry>()
  const ensureDoc = (owner: DocumentOwner, path: string, sourceRequest?: string): void => {
    if(!isTextEditableKind(classifyWorkspaceFile(path)))return
    const key = docKey(owner, path)
    const cached = docCache.get(key)
    // A reopened document keeps its checked baseline while being validated again.
    // A save still checks both the identity and the exact text on disk.
    const current: DocEntry = cached?.state === 'ready' ? cached : { state: 'loading' }
    docCache.put(key, sourceRequest ? { ...current, pendingSource: sourceRequest } : current)
    refreshDoc(owner, path)
  }

  /** 强制重拉：保留旧快照到响应到达——重挂中的岛/预览不闪空。 */
  const refreshDoc = (owner: DocumentOwner, path: string): void => {
    if(!isTextEditableKind(classifyWorkspaceFile(path)))return
    const key = docKey(owner, path)
    void docCache.refresh(key, async () => {
      const doc = await readDocument(owner, path)
      const prev = docCache.get(key)
      const sourceRequest = prev?.pendingSource
      if (!sourceRequest && doc && prev?.state === 'ready' && prev.content === doc.content && prev.fileId === doc.fileId) return prev
      return doc === undefined ? { state: 'missing' } : { state: 'ready', ...doc, ...(sourceRequest && { readFor: sourceRequest }) }
    }).catch((reason: unknown) => {
      if (docCache.get(key)?.state === 'loading') docCache.put(key, { state: 'error' })
      else console.warn('noven-shell: document refresh failed:', reason)
    })
  }


  const submitCreate = (root: string, request: CreateRequest): void => {
    void (async () => {
      const path = await createProjectDoc({ root }, request.folder?.path ?? '', request.folder?.fileId, { kind: 'note', title: request.name })
      if (currentRoot() !== root) return
      canvasInstance.actions.setFocus(root, { kind: 'doc', path, title: path.split('/').pop() ?? path })
      fileSource.refresh()
    })().catch((reason: unknown) => notifyUndo({ text: fmt(t, 'ui.receipt.failedReason', { name: request.name, reason: workspaceIssue(t, reason) }) }))
  }


  const liveBranches = createSnapshotStore<OpenBranches | undefined>(undefined)
  const treeInjected = (): TreeInjected => ({
    get assistantAvailable() { return hasAssistant() },
    watchTree: (root, paths) => liveBranches.set(root && paths.length ? {root,paths} : undefined),
    hooks: { tree: fileSource, project: projectFocus, projectFailure: projects.failed },
    openDoc: (path, title, fileId) => {
      const root = currentRoot()
      if (!root) return
      spatialBridge.dispatch({ root, kind: 'openDoc', path, title, ...(fileId && { fileId }) })
      showCanvas()
    },
    openCreate: kind => {
      if (kind === 'project') return void openProjectFolder()
      const root = currentRoot()
      if (!root) return
      const frame = desks.current(projectFocus.getSnapshot()?.sessionId, root)
      const path = frame?.room && frame.cap?.folderPath
      const fileId = path && frame?.index.byPath.get(path)?.fileId
      canvasInstance.actions.openDialog(root, kind, path && fileId ? { path, fileId } : undefined)
      showCanvas()
    },
    refreshTree: () => { projects.refresh(); fileSource.refresh() },
    setNodeHidden: (path, hidden, fileId) => {
      const root = currentRoot()
      if (!root) return
      void folderOp({ root }, { op: 'present', path, fileId, view: hidden ? 'hidden' : 'file' })
        .then(() => fileSource.refresh())
        .catch(reason => notifyUndo({ text: fmt(t, 'ui.receipt.failedReason', { name: path, reason: workspaceIssue(t, reason) }) }))
    },
  })


  const activeTasks = createSnapshotStore<EngineeringActivity & { root: string }>({ root: '', count: 0, lost: [] })
  const inboxRevision=createSnapshotStore(0)
  const chatRevision=createSnapshotStore(0)
  let notice = 0
  const refreshActivity = () => {
    const root = currentRoot()
    const index = ++notice
    if (root) void engineering(root)<EngineeringActivity>({ op: 'activity' }).then(activity => {
      if (index === notice && root === currentRoot()) activeTasks.set({ root, ...activity })
    }).catch(() => { /* A cookie-only window can still create and edit normally. */ })
  }
  const onWorkspaceChange: CanvasInjected['onWorkspaceChange'] = listener =>
    folderEvents(projectFocus, docCache.snapshot, liveBranches, channel => {
      if(studioNotice?.(channel))return
      if (!channel || channel==='assistant-inbox') inboxRevision.set(inboxRevision.getSnapshot()+1)
      if (!channel || channel==='assistant') chatRevision.set(chatRevision.getSnapshot()+1)
      if (channel==='assistant' || channel==='assistant-inbox') return
      if (channel === 'engineering') return refreshActivity()
      if (!channel) refreshActivity()
      if (channel === 'files') projects.refresh()
      listener(channel)
    })
  const gallery = document.documentElement.lang.startsWith('zh') ? galleryZh : galleryEn
  const workbench: CanvasInjected['workbench'] = {
    api: createWorkbenchApi(), gallery: createGalleryState(), t: key => gallery[key],
  }
  const canvasEdits = studioEdits ?? createSnapshotStore(EMPTY_AI_EDITS)
  const canvas: CanvasInjected = {
    workbench, onWorkspaceChange, get assistantAvailable() { return hasAssistant() },
    forProject: ({ sessionId, root }) => ({
      observeDesk: (read, board) => desks.observe(sessionId, read, board),
      openWorkbench() { canvasInstance.actions.setFocus(root, { kind: 'workbench', title: t('ctx.workbench') }) },
      submitCreate: (request, project) => submitCreate(project, request),
    }),
    hooks: { project: projectFocus, conversation, docs: docCache.snapshot, tree: fileSource, workbench: preferences },
    keyedHooks: { edits: () => canvasEdits, importPack: imports.snapshot },
    pendingEditor, ensureDoc, refreshDoc, refreshWorkspace: fileSource.refresh, readFolder: fileSource.readFolder, openProjectFolder, currentRoot, readDoc,
    readProjectAsset, saveDoc, imports, setAuxiliaryCollapsed,
  }
  const release = [
    projects.subscribe(sync),
    spatialTrash.setFeedback({
      error: (name, error) => notifyUndo({text: fmt(t,'ui.receipt.failedReason',{name,reason:workspaceIssue(t,error)})}),
      restored: (root,name,where) => {
        if(currentRoot()===root) notifyUndo({text:fmt(t,'spatial.trash.restoredAs',{name,where}),moved:{name,where}})
      },
    }),
    spatialTrash.onMutated(fileSource.refresh),
  ]
  return {
    projects, projectFocus, readDocument, owner, choose, supersedeOpening, pickProject, openProjectFolder, openCheckout, registeredCheckout:(path:string)=>knownFolder(path)?.title, activeTasks, refreshActivity, inboxRevision, chatRevision,
    peekTree:fileSource.peek, locateEntry:fileSource.locate,
    async open(row: ProjectRow, destination?:import('noven-ledger/workspace-model').WorkspaceEntry) {
      try {
        const current = startOpening()
        if (currentRoot() !== row.root) await finishEditor()
        if (!current()||row.missing)return
        if(destination && (!destination.fileId||!row.directoryId||!projects.getSnapshot().some(item=>
          !item.missing&&item.directoryId===row.directoryId&&item.root===row.root)))throw new Error('projectChanged')
        open(row)
        if(destination?.fileId&&currentRoot()===row.root){
          const {path,title,fileId}=destination
          spatialBridge.dispatch(destination.dir?{kind:'drillDownFolder',root:row.root,folderPath:path,fileId}
            :{kind:'openDoc',root:row.root,path,title,fileId})
        }
      } catch (error) { notifyUndo({ text: projectIssue(t, error) }) }
    },
    async newDocument(root:string,name:string) {
      const current=startOpening()
      await finishEditor()
      if(!current()||root!==currentRoot())return
      const path=await createProjectDoc({root},'',undefined,{kind:'note',title:name})
      if(current()&&root===currentRoot()){
        canvasInstance.actions.setFocus(root,{kind:'doc',path,title:path.split('/').pop()??path,startWriting:true})
        fileSource.refresh()
      }
    },
    removeLibraryFromSidebar, trashProject, canvasInstance, preferences, desks, conversation, tree: treeInjected(), canvas,
    async createProject(title?: string, options: { git?: boolean; parent?: string } = {}) {
      const current = startOpening()
      await finishEditor()
      if (!current()) return
      const row = await projectOp({ op: 'create', ...options, ...(title !== undefined && { title }) })
      if (!row || row.missing) throw new Error('projectChanged')
      if (row.gitReady === false) notifyUndo({ text: t('create.gitFailed') })
      else if(row.firstVersionIssue)notifyUndo({text:t(row.firstVersionIssue==='author'?'create.localAuthor':'create.firstVersion')})
      return receive(row, current)
    },
    async renameProject(root: string, title: string) {
      await projectOp({ op: 'rename', root, title })
      projects.refresh()
    },
    dispose() { for (const stop of release) stop() },
  }
}

export type Desk = ReturnType<typeof createDesk>
