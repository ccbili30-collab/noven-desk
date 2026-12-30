import { projectArrival } from './motion/project-arrival.ts'
import { WaterLight } from '../controls/icons/index.tsx'
import { LazyPanelBoundary } from './ui/lazy-boundary.tsx'
import { command } from './ui/action-locales.ts'
import { inTrialWindow } from './window-preview.ts'
import { WorkSurface } from './assistant/work-scene.tsx'
import type { Branch } from './assistant/tree-walk.ts'
import { WalkingPaper } from './assistant/WalkingPaper.tsx'
import { WorkMode,WorkThreads } from './assistant/WorkModes.tsx'
import { useProjectRemoval } from './ProjectRemoval.tsx'
import { useWorldEntry } from './pages/WorldEntry.tsx'
import type { ShelfIndex } from '../protocol/studio-shelf.d.ts'
import type { StudioThreads } from '../protocol/studio-threads.d.ts'
import { NativeWork } from './assistant/native-work.tsx'
import { nativeRoom } from './assistant/native-room.ts'
import { usePlacement } from './assistant/placement.ts'
import { chatScope, openChatKey, stash } from './assistant/memory.ts'
import { useInbox } from './assistant/inbox.ts'
import { lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, Suspense } from 'react'
import { attach,useDraftAddress } from './assistant/draft-address.ts'
import type { AssistantChoice } from 'noven-protocol'
import { ready, request, type Choices } from './assistant/api.ts'
import { words } from './assistant/words.ts'
import { spatialBridge } from './canvas/spatial-bridge.ts'
import { deskReference } from './canvas/desk-context.ts'
import { DeskActivity, type RunFocus } from './engineering/desk-context.ts'
import { createRoot } from 'react-dom/client'
import { createSnapshotStore } from 'noven-store'
import { AppearanceEffects } from './appearance.tsx'
import { bindNovenEditorTheme, type NovenColorScheme } from './editor-theme.ts'
import { EntranceFilmEffects } from './entrance-film.ts'
import { SoundtrackEffects } from './soundtrack.ts'
import { injectNovenStyles } from './style.ts'
import { injectGalleryStyles } from '../workbench/client/style.ts'
import { spatialRuntime } from './canvas/spatial-runtime.ts'
import { capturePanelGhost } from './panel-ghost.ts'
import { SpatialCanvasBridge } from './canvas/SpatialCanvasBridge.tsx'
import { asset } from './art.ts'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import { LeftContentTree } from './tree.tsx'
import { zh, en, type ShellT } from './locales.ts'
import { copy } from './window-copy.ts'
import { askText, notifyUndo } from './ui/interact.tsx'
import { TreeEntryFace } from './ui/Navigation.tsx'
import { ActionButton,ActionBar } from './ui/Actions.tsx'
import { Button, Modal } from './ui/primitives.tsx'
import { selector, canvasProps } from './bindings.ts'
import { createDesk } from './desk.ts'
import type { NovenSubject } from './arrangement.ts'
import { StartPage } from './pages/StartPage.tsx'
import '../controls/styles/base.css'
import '../controls/styles/design-platform.css'
import '../controls/styles/focus.css'
import '../controls/styles/scrollbar.css'
import './window.css'
import './assistant/panel.css'

declare const __NOVEN_PREVIEW__: boolean
const PreviewTools = __NOVEN_PREVIEW__ ? lazy(() => import('./engineering/PreviewTools.tsx')) : null
const Engineering = lazy(() => import('./engineering/Panel.tsx').then(m => ({ default: m.Engineering })))
const Panel = lazy(() => import('./assistant/Panel.tsx').then(m => ({ default: m.Panel })))
const Manager = lazy(() => import('./assistant/Manager.tsx').then(m => ({ default: m.Manager })))

const MeHome = lazy(() => import('./pages/MeHome.tsx').then(m => ({ default: m.MeHome })))
const Appearance = lazy(() => import('./settings/AppearanceSettingsSection.tsx').then(m => ({ default: m.AppearanceSettingsSection })))
const Workbench = lazy(() => import('./settings/WorkbenchSection.tsx').then(m => ({ default: m.WorkbenchSection })))

interface StudioOptions { readonly nativeStudio?: string; readonly directoryPicker: boolean; readonly desktop: boolean; readonly firstRun: boolean }
type Page = 'desk' | 'me'
const globalSettings = ['workbench', 'agent'] as const
const projectSettings = ['appearance', ...globalSettings] as const

/** Compose the actual project tree, canvas, editors and optional intelligence in one window. */
export function mount(element: HTMLElement, options: StudioOptions): () => void {
  const trial = inTrialWindow()
  const lang = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en'
  const labels = copy[lang]
  const t: ShellT = key => (lang === 'zh' ? zh : en)[key]
  injectNovenStyles()
  injectGalleryStyles()
  document.documentElement.dataset.novenSubject = 'canvas'
  const native = navigator.userAgent.includes('Electron/')
  document.documentElement.toggleAttribute('data-native-window', native)
  document.documentElement.toggleAttribute('data-mac-window', native && /Mac/.test(navigator.platform))
  const subject = createSnapshotStore<NovenSubject>('canvas')
  const page = createSnapshotStore<Page>('desk')
  const back = () => {
    if (page.getSnapshot() !== 'desk') capturePanelGhost()
    page.set('desk')
  }
  const scheme = createSnapshotStore<NovenColorScheme>('light')
  const theme = {
    getTheme: () => ({ active: { colorScheme: scheme.getSnapshot() } }),
    setTheme(mode: NovenColorScheme) {
      document.body.toggleAttribute('data-ds-dark-theme', mode === 'dark')
      document.documentElement.style.colorScheme = mode
      scheme.set(mode)
    },
  }
  const stopTheme = bindNovenEditorTheme(scheme.getSnapshot, f => scheme.subscribe(() => f(scheme.getSnapshot())))
  const pick = async () => {
    if (trial) return
    if (!options.directoryPicker) return askText({
      title: labels.open, initial: '', confirm: labels.accept, cancel: t('ui.cancel'), placeholder: labels.path,
    })
    const result = await fetch('api/pick-directory', { method: 'POST' })
    if (!result.ok) throw new Error('Directory selection failed')
    return (await result.json() as { path?: string }).path
  }
  const room = options.nativeStudio ? nativeRoom(options.nativeStudio, dark => theme.setTheme(dark ? 'dark' : 'light')) : undefined

  const fold = createSnapshotStore({ auxiliaryCollapsed: true })
  const assistants = createSnapshotStore<AssistantChoice[]>([])
  const useAssistants = selector(assistants)
  const useFold = selector(fold)
  const setFold = (closed: boolean) => {
    if (closed) stash(openChatKey,'')
    fold.set({ auxiliaryCollapsed: closed })
  }
  const desk = createDesk({
    studioNotice:room?.hand.reconcile,studioEdits:room?.activity.edits, t, pick, showCanvas: back, firstRun: options.firstRun, hasAssistant: () => !!room || assistants.getSnapshot().some(ready),
    setAuxiliaryCollapsed: setFold,
    arrive(row, current) {
      projectArrival(row, current, room?.lamp)
    },
  })
  room?.connect(desk)
  const { hooks, ...actions } = desk.tree
  const tree = {
    ...actions, useTree: selector(hooks.tree), useProject: selector(hooks.project),
    useProjectFailure: selector(hooks.projectFailure),
  }
  const canvas = {
    ...canvasProps(desk), useStore: selector(desk.canvasInstance), actions: desk.canvasInstance.actions, t,
  }
  const library = {
    useProjects: selector(desk.projects), onOpenProject: desk.open,
    onRenameProject: desk.renameProject, t,
  }
  const useActivity = selector(desk.activeTasks)
  const useMedia = selector(room?.media ?? createSnapshotStore<{id:string;name:string;root:string}|null>(null))
  const useWalk = selector(room?.walk.branch ?? createSnapshotStore<Branch|null>(null))
  const useThreads=selector(room?.threads ?? createSnapshotStore<StudioThreads>({agentMode:false,current:null,rows:[]}))
  const useShelf=selector(room?.shelf ?? createSnapshotStore<ShelfIndex>({bots:[],computers:[],places:[]}))
  const useNavigation = selector(room?.view ?? createSnapshotStore({following:false,compact:false, visible:false, waiting:false, foldNavigation:false}))
  const usePage = selector(page)
  const useSettings = selector(desk.preferences)
  function Studio() {
    useLayoutEffect(() => {room?.present()}, [])
    useEffect(() => {
      if (typeof window === 'undefined' || window.NovenDesign?.inspect) return
      const devOrTest =
        window.location.search.includes('novenInspect') ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === 'localhost'
      if (devOrTest) void import('../../scripts/noven-design/inspect.js')
    }, [])
    const active = usePage(x => x)
    const project = tree.useProject(x => x)
    const projects = library.useProjects(x => x)
    const conversations=useThreads(value=>value)
    const removal = useProjectRemoval(t, desk, conversations)
    const shelf = useShelf(value=>value)
    const foldedForReading = useNavigation(view => !!view.foldNavigation)
    const atDoor = !project && active==='desk' && options.firstRun && !shelf.visiting && !shelf.chosenBot
    const entry = atDoor && !shelf.bots.length && !shelf.places.length
    const walk = useWalk(state=>state?.root===project?.root?state:null)
    const missing = tree.useTree(value => {
      if (!walk?.fileId || !value || value.scope !== walk.root || value.failed || value.preview) return false
      const row = workspaceIndex(value).byPath.get(walk.path)
      return row?.fileId !== walk.fileId || !!row.hidden
    })
    useLayoutEffect(() => {
      if (missing && walk) room?.walk.invalidate(walk)
    }, [missing, walk])
    const media = useMedia(state=>state?.root===project?.root?state:null)
    const autoNarrow = !media && !walk && (!!entry || foldedForReading)
    const [sidebarFolded, setSidebarFolded] = useState<boolean>()
    useLayoutEffect(() => {
      if (foldedForReading) setSidebarFolded(undefined)
    }, [foldedForReading])
    const narrow = sidebarFolded ?? autoNarrow
    const setNarrow = (value: boolean) => setSidebarFolded(value)
    const sections = project ? projectSettings : globalSettings
    const tabs = trial ? sections.filter(tab => tab !== 'agent') : sections
    const [requestedTab, setSettings] = useState<(typeof projectSettings)[number]>()
    const settings = !project && requestedTab === 'appearance' ? tabs[0] : requestedTab
    const [treeSource,setTree]=useState<HTMLButtonElement | null>(null)
    useEffect(()=>{
      if (!room) return
      const find=(event:KeyboardEvent)=>{
        if (event.defaultPrevented||event.isComposing||event.repeat||event.altKey||event.shiftKey||
            !((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k') ||
            document.querySelector('[aria-modal="true"]') ||
            (event.target instanceof Element && event.target.closest('[data-entry-zone]')))return
        event.preventDefault()
        room.findWork()
      }
      window.addEventListener('keydown',find,true)
      return ()=>window.removeEventListener('keydown',find,true)
    },[])
    const sidebar = useRef<HTMLElement>(null)
    useLayoutEffect(() => {
      const node = sidebar.current
      if (!room || !node) return
      const report = () => room.navigation(node.getBoundingClientRect().width)
      const observer = new ResizeObserver(report)
      observer.observe(node)
      report()
      return () => observer.disconnect()
    }, [])
    useLayoutEffect(()=>room?.projectActions(()=>setSettings('appearance'),back),[])
    const [dialog, setDialog] = useState<'configure'>()
    const configure = useCallback(() => room ? room.settings() : setDialog('configure'), [])
    const world=useWorldEntry({t,desk,room,shelf,projects,browse:options.directoryPicker ? pick : undefined,active:project?.root,page:active,
      expand:()=>{if(!entry)setNarrow(false)},configure,done:back})
    const activity = useActivity(item => item.root === project?.root ? item : undefined)
    const count = activity?.count ?? 0
    const [requested, requestRun] = useState<RunFocus>()
    const [engineering, setEngineering] = useState(false)
    const [expanded, expand] = useState(false)
    const engineeringVisible = engineering && !shelf.visiting && !shelf.chosenBot && !!project && !entry && active === 'desk'
    const providers = useAssistants(x => x)

    const chatOpen = !useFold(x => x.auxiliaryCollapsed) && !room && !trial
    const visible = chatOpen && !entry && active === 'desk' && !!project
    const current = projects.find(row => row.root === project?.root && !row.missing)
    const hostProject = !entry && current ? current : undefined
    const roomOwner = active === 'desk' ? hostProject : undefined
    useLayoutEffect(() => {
      room?.project(hostProject ? {root:hostProject.root, title:hostProject.title, directoryId:hostProject.directoryId, personal:!hostProject.misc} : null)
    }, [hostProject?.root, hostProject?.title, hostProject?.directoryId])
    const agentMode=!!(roomOwner || shelf.visiting) && conversations.agentMode
    const workspace=useRef<HTMLDivElement>(null)
    const roomSection=useRef<HTMLElement>(null)
    useLayoutEffect(()=>{if(workspace.current)workspace.current.inert=!!shelf.visiting},[shelf.visiting])
    useLayoutEffect(()=>{if(roomSection.current)roomSection.current.inert=active !== 'desk'},[active])
    const switchMode=room && (roomOwner || shelf.visiting) && <WorkMode room={room} index={conversations} narrow={narrow}/>
    const scope = !trial && !room && current ? chatScope(current) : undefined
    const surface=usePlacement(scope)
    const {folded:tucked,fold:tuck,revealDocument}=surface
    const inbox=useInbox(desk,project?.root,scope)
    const {refs,pin,caret,queued,point,clearPoint,enqueue,assigned}=useDraftAddress(scope,inbox?.active,desk)
    const available = room ? !shelf.chosenBot && !shelf.visiting : !!inbox?.linked || providers.some(ready)
    const canReference = room ? available : !!inbox?.linked || providers.some(p => ready(p) && p.kind !== 'text')
    const approval = inbox?.tasks.some(task=>task.waiting)
    // One owner decides what is actually in front. Activating a hidden
    // conversation has to bring it forward, not toggle it off behind a full view.
    const chatInFront = visible && !tucked && !(engineeringVisible && expanded)
    const openAssistant = () => { back(); expand(false); tuck(false); setFold(false) }
    const toggleAssistant = () => chatInFront ? setFold(true) : openAssistant()
    useLayoutEffect(() => { expand(false); tuck(false) },[scope])
    useLayoutEffect(() => { if (!engineeringVisible) expand(false) },[engineeringVisible])
    useLayoutEffect(() => { if (!chatOpen) tuck(false) },[chatOpen,tuck])
    useEffect(() => {
      if(room && roomOwner) return room.drop(desk, roomOwner.root)
    },[roomOwner?.root, roomOwner?.directoryId])
    const assistant = !trial && !room && project && !entry && <ActionButton className="nv-mode" action={chatInFront?'foldChat':'chat'}
      aria-pressed={chatInFront} data-approval={approval||undefined} hit={narrow?36:32}
      caption={!narrow?labels.agent:undefined}
      {...(approval&&{title:words.otherWaiting})} onClick={toggleAssistant}/>
    useEffect(() => {
      if (room || trial) return
      const refresh = () => void request<Choices>('state').then(value => assistants.set(value.providers)).catch(() => {})
      refresh()
      window.addEventListener('focus', refresh)
      return () => window.removeEventListener('focus', refresh)
    }, [])
    useEffect(() => {
      if (visible && scope) stash(openChatKey,scope)
    },[visible,scope])
    useEffect(() => {
      return spatialBridge.subscribe(event => {
        if (!project || project.root !== event.root || event.kind === 'relocated' || event.sessionId && event.sessionId!==project.sessionId) return
        if (['openDoc','drillDownFolder','openReference','popToRoot'].includes(event.kind)) {
          expand(false)
          if (chatOpen) revealDocument()
        }
        if (event.kind !== 'pinReference') return
        if(!room && !inbox) return notifyUndo({text:words.fetching})
        const frame = desk.desks.current(project.sessionId, project.root)
        const ref = frame && deskReference(frame, event.ref)
        if (!ref || ref.unavailable) return notifyUndo({ text: words.invalid })
        if (room) {
          if (!room.attach(ref)) notifyUndo({ text: words.invalid })
          return
        }
        pin(old => attach(old,ref))
        openAssistant()
      })
    }, [project?.root, project?.sessionId, pin, !!inbox, chatOpen, revealDocument])
    useEffect(()=>{
      setTree(null)
      const toggle=(event:Event)=>{
        if(agentMode && event instanceof CustomEvent){
          const source:HTMLButtonElement=event.detail
          setTree(prev=>prev===source?null:source)
        } else setNarrow(false)
      }
      window.addEventListener('noven:show-tree',toggle)
      return ()=>window.removeEventListener('noven:show-tree',toggle)
    },[agentMode,project?.root])
    useLayoutEffect(()=>{
      if(!treeSource)return
      treeSource.setAttribute('aria-expanded','true')
      const close=(event:Event)=>{
        if(event.type==='keydown'){
          const key=event as KeyboardEvent
          if(key.key!=='Escape'||key.isComposing||key.defaultPrevented)return
          if(!key.target || (key.target as Element).closest?.('[role=menu],[role=dialog]'))return
          treeSource.focus({preventScroll:true})
        } else if((event.target as Element)?.closest?.('.nv-branch,[data-noven-tree],[role=menu]'))return
        setTree(null)
      }
      const documents=new Set([document,treeSource.ownerDocument])
      for(const doc of documents){
        doc.addEventListener('pointerdown',close,true)
        doc.addEventListener('keydown',close)
      }
      return ()=>{
        treeSource.setAttribute('aria-expanded','false')
        for(const doc of documents){
          doc.removeEventListener('pointerdown',close,true)
          doc.removeEventListener('keydown',close)
        }
      }
    },[treeSource])
    const manage=()=>{if(room)return;if(active==='me')back();else page.set('me')}
    const home=()=>{
      back()
      if(project)spatialBridge.dispatch({root:project.root,sessionId:project.sessionId,kind:'popToRoot'})
    }
    useEffect(() => { if (!project && active !== 'me') back() }, [project, active])
    return <>
      <WaterLight/>
      <WorkSurface desk={desk} room={room} root={roomOwner?.root}>
      <DeskActivity.Provider value={{ entries: activity?.entries ?? [], revision: activity?.revision ?? 0, eventCursor: activity?.eventCursor ?? 0, refresh: desk.refreshActivity,
        show: async run => {
          if (run.root !== project?.root) {
            const owner = projects.find(row => !row.missing && row.root === run.root)
            if (!owner) return notifyUndo({ text: words.invalid })
            await desk.open(owner)
            if (desk.projectFocus.getSnapshot()?.root !== run.root) return
          }
          requestRun(run)
          setEngineering(true)
        } }}>
      <main data-product-frame="" data-remote={!!shelf.visiting||undefined} className="nv-window" data-agent={agentMode||undefined}
        data-chat-focus={visible && inbox && !tucked && surface.placement==='focus' || undefined}
        onFocusCapture={event=>{
          if (event.target.matches('.nv-compose textarea')) spatialRuntime.focusChat()
          else if (event.target.closest('.nv-chat')) spatialRuntime.blurAttention()
        }}
        onBlurCapture={event=>{
          if (event.target.matches('.nv-compose textarea') && spatialRuntime.getSnapshot().attention.kind==='chat') {
            spatialRuntime.blurAttention()
          }
        }} data-engineering={engineeringVisible || undefined} data-chat={visible || undefined} data-narrow={narrow || undefined}>
        <aside ref={sidebar} className="nv-side" data-sidebar="" data-menu-bounds="" onClickCapture={event=>{
          if(!(event.target as HTMLElement).closest('.nv-conversation-media,.nv-work-modes')) room?.leaveFile()
        }}>
          <div className="nv-handle" data-window-drag="">
            <Button variant="plain" className="nv-wordmark" data-nd-toggle="" data-action={narrow?'expandSide':'foldSide'}
              aria-expanded={!narrow} title={command(narrow?'expandSide':'foldSide').label} aria-label={command(narrow?'expandSide':'foldSide').label}
              onClick={()=>setNarrow(!narrow)}>
              <img width="30" height="30" src={asset('noven-mark.png')} alt="" />
            </Button>
          </div>
          {(project || shelf.visiting) && !trial && (switchMode || assistant) && <div className="nv-assistant-slot">{switchMode || assistant}</div>}
          {media && <section className="nv-conversation-media">
            <small>{words.thisConversation}</small>
            <div className="nv-stree-row is-active">
              <Button variant="plain" className="nv-stree-main" aria-current="page" title={media.name}
                onClick={room?.focusMedia}>
                <TreeEntryFace name={media.name} />
              </Button>
            </div>
          </section>}
          {!entry && <WorkThreads entry={world} index={conversations} narrow={narrow} manage={manage} remove={removal.request} root={home}>
          {(folds,header)=><div className="nv-branch" data-route={walk?.navigating||!!treeSource||undefined} data-edge={treeSource?.dataset.novenTree} onContextMenuCapture={()=>{room?.walk.go();back()}} onClickCapture={event => {
             room?.walk.go()
             if ((event.target as HTMLElement).closest('.nv-stree-main,.nv-project-row .nv-stree-root-main,.nv-stree-rail-theme,.nv-stree-act[data-action=more]')) {
               back(); setTree(null)
             }
          }}>
            <LeftContentTree {...tree} folds={folds} renderProject={header} walk={walk} inProject={!media && !entry && active==='desk'} assistantAvailable={canReference} t={t} wide={agentMode||!narrow} expandSidebar={() => setNarrow(false)} />
          </div>}
          </WorkThreads>}
          <ActionBar className="nv-side-foot">
            {!room && <ActionButton action="projects" label={t('create.library')} hit={32} onClick={manage}/>}

            <ActionButton action="settings" hit={32} onClick={() => room ? room.settings("general") : setSettings(tabs[0])}/>
            {!trial && project && !entry && !shelf.visiting && !shelf.chosenBot && active === 'desk' ? <ActionButton className="nv-engine-toggle" hit={32} action="engineering"
              aria-pressed={engineeringVisible} onClick={() => {
                if (!engineering && chatOpen) revealDocument()
                requestRun(undefined)
                setEngineering(!engineering)
              }}>
              {count > 0 && <small data-running={count} title={labels.activeTasks}>{count}</small>}</ActionButton>:null}
          </ActionBar>
        </aside>
        <div ref={workspace} className="nv-workspace">
        {atDoor && <StartPage t={t} entry={world} resume={!entry} bring={room?.bring}/>}
        {!atDoor && <section ref={roomSection} className="nv-room" data-covered={active !== 'desk' || undefined}><SpatialCanvasBridge {...canvas} visible={active === 'desk'} {...(walk && { visit: walk })} assistantAvailable={canReference} {...(room && {findWork:room.findWork})} canChat={available} configureAgent={configure} /></section>}
        {active !== 'desk' && <section hidden={!!entry} className="nv-room nv-window-page">
          <Suspense fallback={null}><MeHome {...library} remove={removal.request} start={()=>world.change('project')} activeRoot={project?.root}/></Suspense>
        </section>}
        {room && roomOwner && <NativeWork desk={desk} room={room} root={roomOwner.root}/>}
        {room && roomOwner && <WalkingPaper room={room} root={roomOwner.root}/>}
        {project && visible && scope && inbox && <Suspense fallback={null}><Panel key={scope} scope={scope} surface={surface} inbox={inbox} desk={desk}
          point={point} clearPoint={clearPoint} assigned={assigned}
          root={project.root} title={project.title ?? labels.agent} providers={providers}
          refs={refs} pin={pin} caret={caret} queued={queued} close={() => setFold(true)} manage={() => setSettings('agent')}/></Suspense>}
        {project && engineeringVisible && <Suspense fallback={null}>
          <Engineering key={project.root} versions={room && project.directoryId ? room.versions.bind(room,project.directoryId):undefined} onHeight={room?.bottom} root={project.root} expanded={expanded} expand={expand} revision={activity?.revision ?? 0} open={desk.openCheckout} registered={desk.registeredCheckout} close={() => setEngineering(false)}
            direct={room ? (_,point)=>{expand(false);return room.direct(desk,project.root,point)} : inbox ? text => { if(enqueue(text))openAssistant() } : undefined}
            requested={requested?.root === project.root ? requested : undefined} lost={activity?.lost ?? []} refreshActivity={desk.refreshActivity}/>
        </Suspense>}
        </div>
      </main>
      {removal.dialog}
      </DeskActivity.Provider>
      </WorkSurface>
      {PreviewTools && <Suspense fallback={null}><PreviewTools /></Suspense>}
      {dialog === 'configure' && <Modal open title={t('create.configure')} closeLabel={labels.close}
        onClose={() => setDialog(undefined)} className="nv-agent-dialog"
        footer={<Button variant="primary" onClick={() => setDialog(undefined)}>{words.done}</Button>}>
        <Suspense fallback={null}><Manager desktop={options.desktop} update={assistants.set} /></Suspense>
      </Modal>}
      <AppearanceEffects current={desk.owner} scheme={scheme} theme={theme} hostManagedTheme={Boolean(room)}/>
      <EntranceFilmEffects current={desk.owner}/>
      <SoundtrackEffects current={desk.owner} subject={subject}/>
      {settings && <Modal open title={room ? labels.appearance : labels.settings} closeLabel={labels.close} onClose={() => setSettings(undefined)} className="nv-window-settings">
        {!room && <div className="nv-window-tabs">
          {tabs.map(tab => <Button variant="plain" key={tab} aria-pressed={tab === settings} onClick={() => setSettings(tab)}>{labels[tab]}</Button>)}
        </div>}
        <Suspense fallback={null}>{settings === 'appearance'
          ? <Appearance t={t} subject={subject} current={desk.owner} nativeHost={Boolean(room)} />
          : settings === 'agent' ? <Manager desktop={options.desktop} update={assistants.set} />
          : <Workbench t={t} useStore={useSettings} actions={desk.preferences.actions} />}</Suspense>
      </Modal>}
    </>
  }
  const root = createRoot(element)
  root.render(<LazyPanelBoundary t={t} onFailure={room?.failed}><Studio /></LazyPanelBoundary>)
  return () => { root.unmount(); room?.close(); desk.dispose(); stopTheme() }
}
