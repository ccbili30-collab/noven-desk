import { contactPose,seedContact } from '../../controls/motion/work-motion.ts'
import { prepareLocalClose } from '../canvas/document-draft.ts'
import { updateDisplayPrefs } from '../palettes.ts'
import { shareStudioTheme } from '../styles/studio-theme.ts'
import { linkProjectVideo } from '../canvas/project-video.ts'
import { connectPreview } from '../engineering/api.ts'
import { roomSelection } from './room-selection.ts'
import { nativeArrange } from './native-arrange.ts'
import { workPresence } from './work-presence.ts'
import { roomFiles } from './room-files.ts'
import { notifyUndo } from '../ui/interact.tsx'
import { words } from './words.ts'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import { findWorkspaceFiles } from '../canvas/workspace-search.ts'
import { treeEntry } from './tree-entry.ts'
import { spatialBridge } from '../canvas/spatial-bridge.ts'
import { treeWalk } from './tree-walk.ts'
import { nativeActivity } from './native-activity.ts'
import type { StudioThreads } from '../../protocol/studio-threads.d.ts'
import type { ShelfAdmission, ShelfIndex, ShelfRequest } from '../../protocol/studio-shelf.d.ts'
import type { StudioActivity, StudioPoint } from '../../protocol/studio-work.d.ts'
import { sharePointer } from './native-pointer.ts'
import { nativeDrop } from './native-drop.ts'
import type { Desk } from '../desk.ts'
import { createSnapshotStore } from 'noven-store'
import type { WorkspaceReference } from 'noven-ledger/workspace-model'

type Owner = { root: string; title: string; directoryId?: string | undefined; personal?:boolean } | null
type View = { managedStatus?:boolean; following: boolean; compact: boolean; visible: boolean; waiting: boolean; edge?: boolean; foldNavigation?:boolean }
const closed: View = { following:false, compact:false, visible: false, waiting: false }

/**
 * [设计意图] 助手和画布各管自己的内容，切换项目只同步当前对象，不替作者发送。
 * 只接受文件窗口交来的独占通道，嵌入的作品无权发号施令。
 * 单独使用工作室时完全不建立通道，保留原浏览器使用方式。
 */
export function nativeRoom(token: string, onHostTheme?: (dark: boolean) => void) {
  const activity = nativeActivity()
  const finder=createSnapshotStore(false)
  let finderReturnFocus: HTMLElement | null = null
  const closeFinder = ()=>{
    port?.postMessage({kind:'find-work',dismiss:true})
  }
  const shelf = createSnapshotStore<ShelfIndex>({bots:[],computers:[],places:[]})
  let shownRemote:ShelfIndex['folder']
  let remoteVisit: { id:string; end:(result:ShelfAdmission)=>void } | undefined
  const threads=createSnapshotStore<StudioThreads>({agentMode:false,current:null,rows:[]})
  const view = createSnapshotStore<View>(closed)
  const display = createSnapshotStore<number>(Infinity)
  let owner: Owner = null
  let port: MessagePort | undefined
  const files = roomFiles((message) => port?.postMessage(message))
  const { media, leaveFile, focusMedia } = files
  let unshare: (()=>void) | undefined
  let boardTurn:string|undefined
  let message:string|undefined
  let exposed=false
  let following=false
  let keepPaper=false
  let runningOn: string | undefined
  const films = new Set<() => void>()
  const disconnectPreview=connectPreview((root)=>{
    const directoryId = owner?.directoryId
    if(!port || !directoryId || root!==owner?.root || runningOn!==directoryId)return
    return (source,tree)=>{
      if(!port || root!==owner?.root || directoryId!==owner.directoryId || runningOn!==directoryId ||
        (tree && tree!==directoryId))return false
      port.postMessage({kind:'preview-open',root,directoryId,source})
      return true
    }
  })
  let session:string|undefined
  let bounds: DOMRect | null = null
  let cue = 0
  function act(action:'show'|'stop'|'write'|'inspect'|'record'|'follow'|'detach',state:StudioActivity,origin?:{x:number;y:number},automatic=false) {
      const latest=activity.current.getSnapshot()
      if(!owner || latest?.session!==state.session || latest.work.turn!==state.work.turn || owner.root!==state.root) return
      if(action==='stop'){hand.stop();presence.halt()}
      const problem=state.work.problem?.item
      if(action==='record' && (!problem || problem!==latest.work.problem?.item))return
      port?.postMessage({kind:action,root:owner.root,directoryId:owner.directoryId,session:state.session,
        turn:state.work.turn,...(action==='follow' && {origin,automatic}),...(action==='record' && {problem})})
    }
  const presence = workPresence(() => bounds, speaking => {
    const serial=++cue, root=owner?.root
    port?.postMessage({kind:'cue', root, serial, speaking})
    return () => port?.postMessage({kind:'quiet', root, serial})
  }, state=>act('show',state), part=>port?.postMessage({kind:'flight',root:owner?.root,...part}),()=>boardTurn,
  (state,origin)=>act('follow',state,origin,true))
  const hand=nativeArrange(token,()=>{
    if(!boardTurn || !session || !owner?.directoryId)return
    return {root:owner.root,directoryId:owner.directoryId,session,turn:boardTurn,...(message?{message}:{})}
  },()=>bounds,presence)
  const stopTrial=hand.trial.state.subscribe(()=>{
    port?.postMessage({kind:'trial',root:owner?.root,directoryId:owner?.directoryId,session,
      trial:hand.trial.state.getSnapshot()})
  })
  let editing=false
  const stopPointer = sharePointer(held=> {
    if(bounds)port?.postMessage({kind:'hand',root:owner?.root,held})
  },(x,y)=>{
    if (!owner || modalOpen || !bounds) return
    if(x!==undefined && y!==undefined && x>=bounds.left && x<=bounds.right && y>=bounds.top && y<=bounds.bottom) return
    port?.postMessage({kind:'attention',root:owner.root,directoryId:owner.directoryId})
  },()=>{
    // Follow state is toggled explicitly; passive canvas gestures never emit implicit detach.
  },active=>{
    if(editing===active) return
    editing=active
    port?.postMessage({kind:'editor-focus', active})
  })
  let layoutFrame=0
  function inset(width:number, leading=false, before=NaN, after=NaN) {
    const hasSides=width>0&&before>=0&&after>=0&&before+after<innerWidth
    const left=hasSides?before:leading?width:0
    const right=hasSides?after:leading?0:width
    document.documentElement.style.setProperty('--nv-inset-before',left+'px')
    document.documentElement.style.setProperty('--nv-inset-after',right+'px')
    document.documentElement.toggleAttribute('data-leading-host',width>0 && leading)
    document.documentElement.style.setProperty('--nv-host-space',width+'px')
    document.documentElement.toggleAttribute('data-docked-host',width>0)
    document.documentElement.toggleAttribute('data-narrow-host',innerWidth-width < 1080)
    cancelAnimationFrame(layoutFrame)
    layoutFrame=requestAnimationFrame(()=>{presence.reposition();walk.refresh()})
  }
  function attach(...refs:WorkspaceReference[]) {
    if (shelf.getSnapshot().chosenBot || shelf.getSnapshot().visiting || !owner || !port || !refs.length || refs.some(ref=>ref.root!==owner?.root || ref.unavailable || (!ref.path && !ref.url))) return false
    port.postMessage({kind:'attach',session,root:owner.root,refs:refs.map(ref=>({
      path:ref.path,folder:!!ref.folder,url:ref.url,fileId:ref.fileId,
    }))})
    return true
  }
  const selection=roomSelection(()=>!modalOpen && !!owner && session && port
    ? {root:owner.root,directoryId:owner.directoryId,session,port}:undefined,attach)
  let pending: StudioPoint | undefined
  let history: {id:string;root:string;directoryId?:string|undefined}|undefined
  let navigationWidth = 0
  let controlsHeight = 0
  const sendNavigation = () => port?.postMessage({kind:'navigation', width:navigationWidth, bottom:controlsHeight})
  let unlist: (() => void) | undefined
  const sendShelf = () => port?.postMessage({
    kind: 'project-index',
    projects: (desk?.projects.getSnapshot() ?? [])
      .filter(row => row.directoryId && !row.misc && !row.missing)
      .map(({title, directoryId, root}) => ({title, directoryId, root})),
  })
  const sendProject = () => {
    if (!port) return
    const point = pending && pending.root===owner?.root && pending.directoryId===owner.directoryId ? pending : undefined
    if (owner) pending = undefined
    const archiveId = history && history.root===owner?.root && history.directoryId===owner.directoryId ? history.id : undefined
    if(archiveId)history=undefined
    port.postMessage({ kind: 'project', project: owner, point, archiveId })
  }
  /** 弹窗由共用控件挂在文档上。只在这一层有增减时通知悬浮输入框让位，不扫描画布内容。 */
  let workbench:Desk['preferences']|undefined
  let design:(()=>void)|undefined
  let showDesk:(()=>void)|undefined
  const reportSettings=()=>port?.postMessage({kind:'workbench',values:workbench?.getSnapshot()})
  let browse: Desk['openProjectFolder'] | undefined
  const walk=treeWalk(data=>port?.postMessage(data))
  let desk:Desk|undefined
  let modalOpen = false
  // Only the trusted desktop parent can hand back a folder chosen in the system picker.
  let choosing:string|undefined
  async function openHistory(id:string, chosen:string, root:unknown, directoryId:unknown, expected:unknown, title:unknown) {
    choosing=id
    const link=port, currentOwner=owner, focus=desk?.projectFocus.getSnapshot()
    // On My Projects or the creation page the visible room is empty, though a project remains selected underneath.
    const matches=()=>choosing===id && link===port && !!link && !modalOpen && currentOwner===owner &&
      root===owner?.root && directoryId===owner?.directoryId && desk?.projectFocus.getSnapshot()===focus &&
      (!currentOwner || focus?.root===currentOwner.root)
    if(matches() && desk && (expected===undefined || (typeof expected==='string' && expected)) && chosen!==root && typeof chosen==='string' && (chosen.startsWith('/') || /^[a-z]:[\\/]/i.test(chosen)) &&
       !chosen.startsWith('//') && !chosen.includes('\0')) {
      try {
        const opened=await desk.pickProject(chosen,row=>{
          if(!matches() || row.missing || row.root!==chosen || !row.directoryId ||
             (expected!==undefined && row.directoryId!==expected))return false
          history={id,root:chosen,directoryId:row.directoryId}
          showDesk?.()
          return true
        },expected,typeof title==='string' && title.trim() && title.length<=256 ? title.trim() : undefined)
        if(opened===chosen)return
      } catch { /* The conversation copy stays open and reports that the folder could not be opened. */ }
    }
    if(history?.id===id)history=undefined
    link?.postMessage({kind:'archive-refused',id})
  }
  function syncDisplay() {
    const active=exposed && !modalOpen && !document.hidden
    const showing=Number.isFinite(display.getSnapshot())
    if (showing!==active) display.set(active ? Date.now() : Infinity)
    hand.present(active)
    if(!active || !following) {
      if(keepPaper) walk.park()
      else walk.leave()
    }
    presence.present(active && !following, active && following)
  }
  function syncWorkspace() {
    const workspace=document.querySelector<HTMLElement>('.nv-workspace')
    if (workspace) workspace.inert = (!exposed && !!owner) || !!media.getSnapshot()
  }
  media.subscribe(syncWorkspace)
  const escape=(event:KeyboardEvent)=>{
    if(media.getSnapshot() && event.key==='Escape' && !modalOpen && !event.defaultPrevented && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      leaveFile()
      return
    }
    if(!following || !exposed || modalOpen || event.defaultPrevented || event.isComposing ||
      event.key!=='Escape' || document.querySelector('[role=menu]'))return
    event.preventDefault()
    event.stopPropagation()
    walk.go()
  }
  const stay = (event:Event) => {
    if(event.type==='pointerdown' && event.target instanceof Element && event.target.closest('.nv-stree-row') && owner?.directoryId)
      port?.postMessage({kind:'show-workspace',root:owner.root,directoryId:owner.directoryId})
    if (event.target instanceof Element && event.target.closest('.nv-side,.nv-room') && !event.target.closest('.nv-work-modes')) presence.stay()
  }
  window.addEventListener('pointerdown',stay,true)
  window.addEventListener('beforeinput',stay,true)
  window.addEventListener('keydown',escape,true)
  document.addEventListener('visibilitychange',syncDisplay)
  function syncModal() {
    const open = !!document.body.querySelector(':scope > [aria-modal="true"], :scope > [role="presentation"] > [aria-modal="true"]')
    if (open === modalOpen) return
    modalOpen = open
    if(open)leaveFile()
    selection.sync()
    syncDisplay()
    port?.postMessage({kind:'modal',open})
  }
  const modals = new MutationObserver(syncModal)
  function connect(event: MessageEvent) {
    // A file parent serializes to null in this sandbox. Require its actual ancestor origin plus a one-way challenge.
    if (event.source !== window.parent || window === window.parent || window.parent !== window.top ||
        location.ancestorOrigins[0] !== 'file://' || !['null','file://'].includes(event.origin) ||
        event.data?.kind !== 'noven-room' || event.data.proof !== token.slice(0,64) ||
        !event.ports[0] || port) return
    port = event.ports[0]
    port.onmessage = ({ data, ports }) => {
      if(data?.kind==='host-theme' && typeof data.dark==='boolean'){
        onHostTheme?.(data.dark)
        return
      }
      if(data?.kind==='soften-accents' && typeof data.on==='boolean'){
        updateDisplayPrefs({softenAccents:data.on})
        return
      }
      if(data?.kind==='finder'){
        window.removeEventListener('pointerdown',closeFinder,true)
        finder.set(data.open===true)
        if(data.open===true){
          finderReturnFocus=document.activeElement instanceof HTMLElement ? document.activeElement : null
          window.addEventListener('pointerdown',closeFinder,true)
        } else if(data.focus===true){
          const target=finderReturnFocus
          finderReturnFocus=null
          const canFocus=!!target && target.isConnected && target!==document.body &&
            !target.hasAttribute('disabled') && !target.closest('[inert],[hidden],[aria-hidden="true"]')
          if(canFocus) target.focus({preventScroll:true})
          if(!canFocus || document.activeElement!==target){
            document.querySelector<HTMLElement>(
              '.nv-workspace [tabindex]:not([tabindex="-1"]), .nv-side button:not([disabled]), button:not([disabled])'
            )?.focus({preventScroll:true})
          }
        } else {
          finderReturnFocus=null
        }
        return
      }
      if ((data?.kind === 'find-files' || data?.kind === 'find-open') && ports?.[0]) {
        const response=ports[0]
        const here=desk?.projectFocus.getSnapshot()
        const inventory=desk?.tree.hooks.tree.getSnapshot()
        const valid=!!here && !!desk && !modalOpen && here.root===owner?.root &&
          !!owner.directoryId && data.directoryId===owner.directoryId && !shelf.getSnapshot().visiting
        if (data.kind==='find-files') {
          const entries=valid && inventory?.scope===here.root && typeof data.query==='string' &&
            data.query.length<=160 ? workspaceIndex(inventory).visible:[]
          const results=data.query ? entries.length?findWorkspaceFiles(data.query,here?.root,entries,60,true):[]:
            entries.filter(entry=>!entry.hidden&&!entry.path.includes('/')).slice(0,60)
          response.postMessage(results?.map(({title,path,fileId,dir})=>({title,path,fileId,dir}))??[])
        } else {
          const row=valid && desk && typeof data.path==='string' ? treeEntry(desk,here.root,data.path):null
          if (!here || !owner?.directoryId || !row?.fileId || row.fileId!==data.fileId) response.postMessage(false)
          else {
            presence.stay()
            walk.leave()
            showDesk?.()
            const scope={root:here.root,sessionId:here.sessionId,fileId:row.fileId}
            const delivered=spatialBridge.dispatch(row.dir?{...scope,kind:'drillDownFolder',folderPath:row.path}
              :{...scope,kind:'openDoc',path:row.path,title:row.title})
            const opened = delivered || spatialBridge.pending(here.root,here.sessionId)
            if (opened) port?.postMessage({kind:'show-workspace', root:here.root, directoryId:owner.directoryId})
            response.postMessage(opened)
          }
        }
        response.close()
        return
      }
      if (data?.kind === 'project-video' && ports?.[0]) {
        const { root, directoryId, source } = data
        const active = () => !!owner && owner.root === root && owner.directoryId === directoryId
        if (!active()) {
          ports[0].close()
          return
        }
        const open = async (automatic:boolean) => {
          if (!desk || !active() || modalOpen || document.hidden) return
          if (!automatic) {
            presence.stay()
            walk.leave()
          }
          return await files.open(desk, root, {kind:'visit-file',path:source.file,line:null,column:null,expectedId:source.fileId}, null, () => showDesk?.()) === true
        }
        const close = linkProjectVideo(root,directoryId,source,ports[0],active,open,() => films.delete(close))
        films.add(close)
        return
      }
      if (data?.kind === 'prepare-local-close' && ports?.[0]) {
        const reply = ports[0]
        void prepareLocalClose().catch(() => false).then(ready => {
          reply.postMessage(ready)
          reply.close()
        })
        return
      }
      if (data?.kind==='shelf-index') {
        const index=data.index
        if(index && Array.isArray(index.bots) && Array.isArray(index.computers) && Array.isArray(index.places)) {
          const folder=shownRemote
          if(!index.visiting)shownRemote=undefined
          shelf.set(folder && folder.key===index.visiting?.key ? {...index,folder}:index)
        }
        return
      }
      if(data?.kind==='remote-list-view' && data.key && data.key===shelf.getSnapshot().visiting?.key){
        window.dispatchEvent(new Event('noven:remote-files'))
        return
      }
      if(data?.kind==='remote-list'){
        const value=shelf.getSnapshot()
        shownRemote=data.folder
        if(shownRemote && shownRemote.key===value.visiting?.key)shelf.set({...value,folder:shownRemote})
        return
      }
      if(data?.kind==='shelf-result' && remoteVisit && data.request===remoteVisit.id) {
        remoteVisit.end(data.ok===true ? {ok:true,...(typeof data.localFolder==='string'?{localFolder:data.localFolder}:{})} : {ok:false, issue:data.issue,...(typeof data.confirmFolder==='string'?{confirmFolder:data.confirmFolder}:{})})
        return
      }
      if(data?.kind==='preview-available'){
        if(owner && data.root===owner.root && data.directoryId===owner.directoryId)
          runningOn=data.active===true?owner.directoryId:undefined
        return
      }
      if(data?.kind==='board-turn') {
        const {root,directoryId,session:chat,turn,message:opening,running}=data
        if(typeof root==='string' && typeof directoryId==='string' && typeof chat==='string' &&
          typeof turn==='string' && typeof running==='boolean' && chat!==session)
          hand.background({root,directoryId,session:chat,turn},typeof opening==='string'?opening:undefined,running)
        return
      }
      if(data?.kind==='thread-index'){
        if(typeof data.threads?.agentMode==='boolean' && Array.isArray(data.threads.rows)){
          threads.set(data.threads)
        }
        return
      }
      if(data?.kind==='hide-media')return files.hide(data.id)
      if(data?.kind==='visit-file' || data?.kind==='show-media') {
        if(!desk || !session || !owner || data.session!==session || data.root!==owner.root ||
          data.directoryId!==owner.directoryId || modalOpen || document.hidden) return
        presence.stay()
        walk.leave()
        const active = activity.current.getSnapshot()
        const current = active?.session === session && active.root === owner.root ? active : null
        void files.open(desk, owner.root, data, current, () => showDesk?.())
        return
      }
      if(data?.kind==='lift')return walk.carry(data.token)
      if(data?.kind==='borrow' && following)return walk.borrow(data.token)
      if(data?.kind==='pose' && following && walk.owns(data.token))return contactPose(data.pose)
      if (data?.kind === 'settled' && following && walk.owns(data.token)) {
        const work = activity.current.getSnapshot()?.work
        if (work && !work.working && !work.waiting && !work.stopping) {
          if(Number.isFinite(data.at?.x)&&Number.isFinite(data.at?.y))seedContact(data.at)
          presence.settle(() => walk.carry(data.token))
        }
        return
      }
      if(data?.kind==='locate'){
        const now=activity.current.getSnapshot()
        if(owner && desk && exposed && following && !modalOpen && !document.hidden &&
          owner.root===data.root && owner.directoryId===data.directoryId && session===data.session &&
          now && now.root===owner.root && now.session===session && now.work.turn===data.turn)
          void walk.locate(desk,activity.current.getSnapshot,data)
        else port?.postMessage({kind:'located',token:data.token,shown:false})
        return
      }
      if (data?.kind==='workbench') {
        const value=data.value
        if(workbench && typeof value==='boolean'){
          const actions=workbench.actions
          if(data.key==='autoSave')actions.setAutoSave(value)
          if(data.key==='restoreCanvas')actions.setRestoreCanvas(value)
          if(data.key==='lineNumbers')actions.setLineNumbers(value)
        }
        reportSettings()
        return
      }
      if(data?.kind==='project-design' && !modalOpen && owner && owner.root===data.root && owner.directoryId===data.directoryId) {
        design?.()
        return
      }
      if(data?.kind==='cancel-folder' && data.id===choosing){
        choosing=undefined
        return
      }
      if(data?.kind==='archive-folder' && typeof data.id==='string' && data.id.length<=128) {
        void openHistory(data.id,data.chosen,data.root,data.directoryId,data.expectedDirectory,data.title)
        return
      }
      if(data?.kind==='browse' && !modalOpen && (data.root??null)===(owner?.root??null)){
        void browse?.()
        return
      }
      if(data?.kind==='select-reference'){
        selection.take(data.id)
        return
      }
      if(data?.kind==='choose' && session && data.session===session && owner?.root===data.root &&
          owner?.directoryId===data.directoryId) {
        if (data.choice==='show') {
          const trial=hand.trial.state.getSnapshot()
          if (trial?.id===data.id && trial?.phase==='failed')
            document.querySelector<HTMLButtonElement>('.nv-layout-notice [data-action="retryLayout"]')?.focus()
          else hand.trial.reveal(data.id)
        }
        if (data.choice==='decline' || data.choice==='use') hand.trial.decide(data.id,data.choice)
        return
      }
      if (data?.kind === 'yield' && owner && data.root === owner.root && data.serial === cue) {
        presence.release()
        return
      }
      if (data?.kind === 'chat-contact' && owner && data.root === owner.root && data.session===session) {
        const page=document.documentElement
        if(data.pose==='answer' || data.pose==='ask') page.dataset.chatContact=data.pose
        else delete page.dataset.chatContact
      }
      if (data?.kind === 'bounds' && data.root === owner?.root) {
        bounds = data.rect ? DOMRect.fromRect(data.rect) : null
        document.documentElement.style.setProperty('--nv-work-clearance',Number.isFinite(data.clearance)?
          Math.max(0,Math.min(innerHeight,data.clearance))+'px':'0px')
        document.documentElement.style.setProperty('--nv-input-clearance',bounds && bounds.top>0 && !data.inset?
          Math.max(0,innerHeight-bounds.top)+'px':'0px')
        presence.dock(data.home)
        inset(Number.isFinite(data.inset) && data.inset>0 && data.inset<innerWidth ? data.inset : 0,data.leading===true,Number(data.before),Number(data.after))
      }
      if (data?.kind === 'activity' && owner && data.root === owner.root && data.directoryId===owner.directoryId) {
        if (data.session && data.session!==session) return
        if (!data.work) presence.idle()
        activity.receive(data.session && data.work ? data as StudioActivity : null)
        hand.reconcile('activity')
      }
      if(data?.kind==='admitted' && owner && !boardTurn && session && data.session===session &&
        data.root===owner.root && data.directoryId===owner.directoryId && typeof data.message==='string') {
        presence.admitted(data.message)
      }
      if((data?.kind==='submitted'||data?.kind==='withdrawn') && typeof data.session==='string' &&
        typeof data.message==='string' && data.message.length<=512) {
        if(data.kind==='withdrawn') hand.withdrawn(data.session,data.message)
        if(owner && data.root===owner.root && data.directoryId===owner.directoryId && session && data.session===session){
          presence.submitted(data.message,data.kind==='withdrawn',data.origin)
          if(data.kind==='submitted' && owner.directoryId) hand.submitted(owner.root,owner.directoryId,session,data.message,walk.paper.getSnapshot())
        }
      }
      if (data?.kind === 'view' && data.root === owner?.root && data.directoryId===owner?.directoryId) {
        if(session!==data.session || (typeof data.stopped==='string' && data.stopped===boardTurn)){
          walk.leave()
          if(session!==data.session) {hand.away();leaveFile();presence.reset()}
          else {hand.stop();presence.halt()}
        }
        keepPaper=data.keepPaper===true
        following=data.following===true
        if(following)leaveFile()
        exposed=data.canvasExposed===true
        syncWorkspace()
        syncDisplay()
        if(owner && data.session && typeof data.boardTurn==='string' &&
          (data.boardTurn!==boardTurn || data.message!==message))
          presence.began(owner.root,data.session,data.boardTurn,data.message)
        boardTurn=typeof data.boardTurn==='string' ? data.boardTurn:undefined
        message=typeof data.message==='string'?data.message:undefined
        if (!data.visible || session!==data.session) delete document.documentElement.dataset.chatContact
        session=data.session
        selection.sync()
        hand.reconcile('activity')
        view.set({following,managedStatus:data.managedStatus===true,compact:data.compact===true, visible:data.visible===true, waiting:data.waiting===true,
          edge:data.edge===true, foldNavigation:data.foldNavigation===true})
      }
    }
    port.postMessage({ kind: 'ready', token: token.slice(64) })
    if (editing) port.postMessage({kind:'editor-focus', active:true})
    unshare=shareStudioTheme(port)
    modals.observe(document.body,{childList:true})
    syncModal()
    sendNavigation()
    sendProject()
    sendShelf()
  }
  // The workspace is ready after the first successful commit, not when the bundle starts.
  let announced = false
  return {
    present(){
      if(announced)return
      announced=true
      window.addEventListener('message',connect)
      window.parent.postMessage({kind:'noven-listening'},'*')
    },
    failed(){
      leaveFile()
      walk.leave()
      hand.reset()
      presence.reset()
      if(port)port.postMessage({kind:'surface-failed'})
      else window.parent.postMessage({kind:'noven-failed'},'*')
    },
    view, display, activity, hand, presence, walk, media, leaveFile, focusMedia, threads,
    shelf,finder,
    shelfAction: (action: Exclude<ShelfRequest,{kind:'remote-project'}>)=>port?.postMessage(action),
    projectParent(computer:string) {
      return new Promise<string>(resolve=>{
        if(!port || modalOpen)return resolve('')
        const {port1,port2}=new MessageChannel()
        const finish=(value:unknown)=>{
          window.clearTimeout(timer)
          port1.close()
          resolve(typeof value==='string'?value:'')
        }
        const timer=window.setTimeout(()=>finish(''),16000)
        port1.onmessage=event=>finish(event.data)
        port.postMessage({kind:'project-parent',computer},[port2])
      })
    },
    folderDropped(file:File) {
      return new Promise<string>(resolve=>{
        if(!port||owner||modalOpen)return resolve('')
        const {port1,port2}=new MessageChannel()
        const timer=window.setTimeout(()=>{port1.close();resolve('')},3500)
        port1.onmessage=event=>{
          window.clearTimeout(timer)
          port1.close()
          resolve(!owner && typeof event.data==='string'?event.data:'')
        }
        port.postMessage({kind:'folder-drop',file},[port2])
      })
    },
    remoteProject(action: Omit<Extract<ShelfRequest,{kind:'remote-project'}>,'kind'|'request'>) {
      return new Promise<ShelfAdmission>(resolve=>{
        if(!port || remoteVisit) return resolve({ok:false})
        const id=crypto.randomUUID()
        const end=(result:ShelfAdmission)=>{
          if(remoteVisit?.id!==id)return
          window.clearTimeout(timeout)
          remoteVisit=undefined
          resolve(result)
        }
        const timeout=window.setTimeout(()=>end({ok:false}),action.action==='clone'?625000:120000)
        remoteVisit={id,end}
        port.postMessage({...action,kind:'remote-project',request:id})
      })
    },
    perspective(agent:boolean){
      const bot=shelf.getSnapshot().chosenBot
      if(bot)return port?.postMessage({kind:'bot-mode',key:bot,agent})
      const remote=shelf.getSnapshot().visiting
      if(remote)return port?.postMessage({kind:'remote-mode',key:remote.key,agent})
      if(owner?.directoryId)port?.postMessage({kind:'perspective',agent,directoryId:owner.directoryId})
    },
    editThread(directoryId:string,id:string,action:import('../../protocol/studio-threads.d.ts').ThreadAction,title?:string){
      const from=shelf.getSnapshot().visiting?.key??shelf.getSnapshot().chosenBot
      if(from)return port?.postMessage({kind:'return-thread',from,id,directoryId,action,title})
      if(owner?.directoryId)port?.postMessage({kind:'thread-action',from:owner.directoryId,directoryId,id,action,title})
    },
    openThread(directoryId:string,id:string|null){
      const from=shelf.getSnapshot().visiting?.key??shelf.getSnapshot().chosenBot
      const source=from??owner?.directoryId
      if(source&&(from||(!id&&source!==directoryId)))return port?.postMessage({kind:'return-thread',from:source,id,directoryId})
      if(owner?.directoryId)port?.postMessage({kind:'thread',id,directoryId,from:owner.directoryId})
    },
    takePaper(intent: 'edit' | 'desk') {
      const paper = walk.paper.getSnapshot()
      const here = desk?.projectFocus.getSnapshot()
      walk.go()
      walk.leave()
      if (!desk || !here || !paper || here.root !== paper.root) return
      if (treeEntry(desk, here.root, paper.path)?.fileId !== paper.fileId) {
        notifyUndo({ text: words.invalid })
        return
      }
      if (intent === 'edit') {
        const { text, line, span: [at] } = paper.settled
        const start = at ? text.lastIndexOf('\n', at - 1) + 1 : 0
        const end = text.indexOf('\n', start)
        const expected = text.slice(start, end < 0 ? undefined : end)
        const request = { kind:'visit-file' as const, path:paper.path, expectedId:paper.fileId, line, column:at - start + 1 }
        void files.open(desk, here.root, request, null, () => showDesk?.(), expected)
        return
      }
      const scope = { root: here.root, sessionId: here.sessionId }
      spatialBridge.dispatch({ ...scope, kind: 'openDoc', path: paper.path, fileId: paper.fileId, target: 'desk' })
    },
    projectActions(open:()=>void,show:()=>void){
      design=open
      showDesk=show
      return ()=>{if(design===open)design=undefined;if(showDesk===show)showDesk=undefined}
    },
    connect(active:Desk){
      desk=active;workbench=active.preferences;browse=active.openProjectFolder;hand.connect(active);selection.connect(active)
      unlist?.()
      unlist=active.projects.subscribe(sendShelf)
      sendShelf()
    },
    act,
    shareSpots(state:StudioActivity,spots:object){
      if(port && state.root===owner?.root && state.session===session)
        port.postMessage({kind:'work-spots',root:state.root,session,turn:state.work.turn,spots})
    },
    prepareWorkspace: () => port?.postMessage({kind:'prepare-workspace'}),
    lamp: (from: import('../../controls/motion/transfer.ts').Box) => port?.postMessage({kind:'open-lamp',from}),
    project(project: Owner) {
      if (project?.root !== owner?.root || project?.directoryId !== owner?.directoryId) {
        films.forEach(close => close())
        leaveFile()
        hand.away()
        runningOn=undefined
        presence.reset()
        following=false
        exposed=false
        delete document.documentElement.dataset.chatContact
        syncDisplay()
        view.set(closed)
        activity.receive(null)
        boardTurn=undefined
        message=undefined
        session=undefined
        bounds=null
        document.documentElement.style.removeProperty('--nv-work-clearance')
        inset(0)
      }
      owner = project
      selection.sync()
      sendProject()
    },
    bottom: (pixels:number) => {
      controlsHeight=pixels
      sendNavigation()
    },
    navigation: (width:number) => {
      navigationWidth = width
      sendNavigation()
    },
    versions: (directoryId:string) => port?.postMessage({kind:'versions',directoryId}),
    findWork: (chats=false) => port?.postMessage({kind:'find-work',chats}),
    library: () => port?.postMessage({kind:'library'}),
    bring: () => port?.postMessage({kind:'library', bring:true}),
    settings: (pane: 'general'|'agents' | 'bots' = 'agents') => port?.postMessage({ kind: 'settings', pane }),

    attach,
    /** 工程预览可能属于另一份副本。沿用「打开为项目」的保存与登记流程，
     * 待画布切到已核对的副本后，只把这一次选点交给副本的对话。 */
    async direct(desk:Desk, origin:string, point:StudioPoint) {
      const source=owner?.directoryId
      const current=()=>port && !shelf.getSnapshot().chosenBot && !shelf.getSnapshot().visiting && source && owner?.root===origin && owner.directoryId===source &&
        desk.projectFocus.getSnapshot()?.root===origin
      if (!current() || !point.ref.fileId || !point.ref.revision) return false
      if (point.root===origin) {
        if (point.directoryId!==source) return false
        port?.postMessage({kind:'direct',root:origin,session,point})
        return true
      }
      return await desk.pickProject(point.root, row=>{
        if(!current() || row.missing || row.root!==point.root || row.directoryId!==point.directoryId) return false
        pending=point
        return true
      },point.directoryId)===point.root
    },
    diagnose(state:StudioActivity,path:string) {
      const item=activity.current.getSnapshot()
      const step=item?.work.step
      const original=step?.originals?.find(ref=>ref.path===path)
      if(!port || !original || item?.session!==state.session || item.work.turn!==state.work.turn ||
        owner?.root!==state.root || !step?.failed || step.id!==state.work.problem?.item ||
        step.id!==item.work.problem?.item || !step.paths.includes(path))return false
      const { fileId,revision }=original.file
      port.postMessage({kind:'diagnose',root:state.root,session:state.session,turn:state.work.turn,
        problem:step.id,refs:[{path,folder:false,fileId,revision}]})
      return true
    },
    correct(state:StudioActivity,changeId:string,path:string,fileId:string,revision:string) {
      const latest=activity.current.getSnapshot()
      if(!port || latest?.session!==state.session || latest.work.turn!==state.work.turn ||
         owner?.root!==state.root || !latest.work.edits.some(edit=>edit.path===path && edit.id===changeId)) return false
      port.postMessage({kind:'correct',root:state.root,session:state.session,turn:state.work.turn,
        changeId,refs:[{path,fileId,folder:false,revision}]})
      return true
    },
    drop: (desk:Desk,root:string) => nativeDrop(desk,root,()=>bounds,
      label=>port?.postMessage({kind:'preview',root,label}),attach),
    close() {
      unlist?.()
      leaveFile()
      walk.leave()
      presence.reset()
      cancelAnimationFrame(layoutFrame)
      window.removeEventListener('pointerdown',stay,true)
      window.removeEventListener('beforeinput',stay,true)
      window.removeEventListener('keydown',escape,true)
      document.removeEventListener('visibilitychange',syncDisplay)
      window.removeEventListener('message', connect)
      films.forEach(close => close())
      disconnectPreview()
      hand.dispose()
      modals.disconnect()
      selection.close()
      stopTrial()
      window.removeEventListener('pointerdown',closeFinder,true)
      stopPointer()
      unshare?.()
      remoteVisit?.end({ok:false})
      shownRemote=undefined
      port?.close()
    },
  }
}
