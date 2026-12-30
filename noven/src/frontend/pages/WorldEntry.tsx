import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button, Input, glyph } from '../ui/primitives.tsx'
import type { Desk } from '../desk.ts'
import type { ShellT } from '../locales.ts'
import type { nativeRoom } from '../assistant/native-room.ts'
import {cloneName,cloneSource,validCloneName} from '../../protocol/clone-source.ts'
import { nextWorld } from '../../protocol/world-name.ts'
import type { RemoteCreationIssue, ShelfIndex } from '../../protocol/studio-shelf.d.ts'
import { projectIssue, type ProjectRow } from '../projects-api.ts'
import { inTrialWindow } from '../window-preview.ts'
import { onBlankBackground } from '../ui/blank-background.ts'
import { useEntryKeys } from '../ui/use-entry-keys.ts'
import './world-entry.css'

function explainCreation(t: ShellT, issue?: RemoteCreationIssue) {
  switch(issue) {
    case 'name': return t('create.remoteName')
    case 'parent': return t('create.remoteLocation')
    case 'conflict': return t('create.remoteConflict')
    case 'access': return t('create.remoteAccess')
    case 'legacyGit': return t('create.legacyGit')
    case 'author': return t('create.remoteAuthor')
    case 'initialise': return t('create.remoteGit')
    case 'commit': return t('create.remoteCommit')
    default: return t('create.remoteUnconfirmed')
  }
}

type Step = 'choose'|'assistants'|'project'|'name'|'path'
type EntryOptions = {
  t: ShellT
  desk: Desk
  room: ReturnType<typeof nativeRoom> | undefined
  shelf: ShelfIndex
  projects: readonly ProjectRow[]
  browse: (() => Promise<string | undefined>) | undefined
  active: string | undefined
  page: string
  expand(): void
  configure(): void
  done(): void
}

/** A single selection moves from the room or the header into its own slot. No temporary project switch. */
export function useWorldEntry(options: EntryOptions) {
  const {t, room, shelf, desk, browse} = options
  const [step, set] = useState<Step>()
  const [computer, target] = useState('')
  const [parent, saveTo] = useState('')
  const [directory, openFrom] = useState('')
  const folder = step === 'path' ? directory : parent
  const locate = step === 'path' ? openFrom : saveTo
  const [git, setGit] = useState(false)
  const [cloning,setClone]=useState(false)
  const [url,setUrl]=useState('')
  const [folderName,rename]=useState('')
  const [name, setName] = useState('')
  const [error, report] = useState('')
  const [review, setReview] = useState(false)
  const [details, show] = useState(false)
  const [busy, lock] = useState(false)
  const pending = useRef(false)
  const initiator = useRef<HTMLElement>()
  const server = shelf.computers.find(row => row.key === computer)
  const suggestion = nextWorld(computer
    ? shelf.places.filter(place => place.computer === computer)
    : options.projects)
  const canOpenFolder = !inTrialWindow()
  const parents=desk.projects.parent
  const localParent=useSyncExternalStore(parents.subscribe,parents.getSnapshot)
  const destination=step==='name' && (computer||cloning) && canOpenFolder ? computer : undefined
  const [proposed, propose]=useState<{key:string; folder:string}>()
  useEffect(()=>{
    if(destination===undefined || !room) return
    let active=true
    void room.projectParent(destination).then(path=>{if(active) propose({key:destination,folder:path})})
    return ()=>{active=false}
  },[room,destination])
  const parentHint=destination===undefined?localParent:proposed?.key===destination?proposed.folder:''
  function change(value: Step | undefined,clone=false) {
    if (pending.current) return
    setReview(false)
    if (value) options.expand()
    if (!options.active && (value === 'name' || value === 'path' || (value === 'project' && !canOpenFolder))) {
      room?.prepareWorkspace()
    }
    if (!step && value && document.activeElement instanceof HTMLElement) initiator.current = document.activeElement
    report('')
    show(false)
    setClone(clone)
    set(value === 'project' && !canOpenFolder ? 'name' : value)
    if (!value) {
      setName('')
      setUrl('')
      rename('')
      openFrom('')
      saveTo('')
      target('')
      setGit(false)
    }
  }
  const back = () => {
    if (pending.current) return
    if (details) return show(false)
    if (cloning) return change('name')
    if (canOpenFolder && (step === 'name' || step === 'path')) return change('project')
    change(undefined)
    requestAnimationFrame(() => initiator.current?.isConnected && initiator.current.focus({preventScroll:true}))
  }
  useEffect(() => {
    if (!step) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return
      e.preventDefault()
      back()
    }
    const detach = onBlankBackground(back)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      detach()
    }
  }, [step, details, cloning])
  const place = useRef(0)
  useLayoutEffect(() => {
    place.current++
    desk.supersedeOpening()
    if (!pending.current) change(undefined)
  }, [options.active, options.page, shelf.visiting?.key, shelf.chosenBot])

  async function run(job: () => Promise<boolean>) {
    if (pending.current) return
    const from = place.current
    pending.current = true
    lock(true)
    report('')
    try {
      if (await job()) {
        pending.current = false
        change(undefined)
        if (place.current === from) options.done()
      }
    } catch (e) {
      report(projectIssue(t,e))
    } finally {
      pending.current = false
      if (place.current !== from) change(undefined)
      lock(false)
    }
  }
  const begin = (action: 'create'|'open') => {
    if(action==='create'&&cloning){
      const source=cloneSource(url,!computer)
      if(!room||!source)return report(t('create.cloneAddress'))
      if(!validCloneName(folderName.trim()))return report(t('create.remoteName'))
      if(computer&&!server)return report(t('create.remoteError'))
      const from=place.current
      return run(async()=>{
        const response=await room.remoteProject({computer,action:'clone',title:folderName.trim()||cloneName(source),folder:folder.trim()||parentHint,url:source,git:true})
        if(!response.ok){
          report(t(response.issue==='targetTaken'?'create.cloneTaken':response.issue==='address'?'create.cloneAddress':'create.cloneUnknown'))
          return false
        }
        if(computer)return true
        if(from!==place.current || !response.localFolder)return false
        return !!await desk.pickProject(response.localFolder)
      })
    }
    const requested = name.trim() || suggestion
    if (action === 'create' && !name.trim() && !pending.current) setName(requested)
    if (computer) {
      if (!server || !room) return report(t('create.remoteError'))
      return run(async () => {
        const result = await room.remoteProject({computer, action, title:requested, folder:folder.trim()||(action==='create'?parentHint:''), git:action==='create' && git})
        if (!result.ok && action==='create' && result.confirmFolder) {
          set('path')
          show(false)
          openFrom(result.confirmFolder)
          setReview(true)
        } else if (!result.ok) {setReview(false);report(action==='create' ? explainCreation(t,result.issue) : t('create.remoteError'))}
        return result.ok
      })
    }
    if (action === 'open') {
      if (!browse && step !== 'path') return change('path')
      if (!options.active) room?.prepareWorkspace()
      return run(async () => !!await desk.pickProject(step === 'path' ? directory.trim() : undefined))
    }
    // Reject a name already visible here before leaving the editor. The server still
    // reserves the directory exclusively, including work created by another window.
    if (options.projects.some(row => row.title === requested)) return report(t('me.home.nameTaken'))
    return run(async () => !!await desk.createProject(requested, {git, ...(folder && {parent:folder})}))
  }
  const allowDrop=!!room && !options.active && canOpenFolder && !step && !busy
  function dropped(file?:File){
    if(!allowDrop||!room)return
    change('project')
    const from = place.current
    return run(async()=>{
      const folder=file && await room.folderDropped(file)
      if (from !== place.current) return false
      if(!folder){report(t('create.oneFolder'));return false}
      return !!await desk.pickProject(folder)
    })
  }
  useEffect(()=>{
    if(!browse||step||busy||!canOpenFolder)return
    const key=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.key.toLowerCase()!=='o'||!(event.metaKey||event.ctrlKey)||event.altKey||event.shiftKey)return
      if(document.querySelector('[aria-modal=true]'))return
      event.preventDefault()
      void desk.openProjectFolder()
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[browse,step,busy,desk,canOpenFolder])
  function bot() {
    change(undefined)
    if (room) room.shelfAction({kind:'bot'})
    else options.configure()
  }
  return { ...options, step, busy, canOpenFolder, allowDrop,dropped, name, git, folder, parentHint, details, show, report, setName, locate, setGit, computer,
    cloning,url,setUrl,folderName,rename, suggestion, error, review, setReview, change, back, begin, bot, server,
    chooseComputer(key: string) {
      if (key !== computer) {
        saveTo('')
        openFrom('')
      }
      setReview(false)
      target(key)
      show(false)
      report('')
    },
    pickParent: () => run(async () => {
      const selected = await browse?.()
      if (selected) {saveTo(selected); show(false)}
      return false
    })
  }
}
export type WorldEntry = ReturnType<typeof useWorldEntry>

function Destination({entry:e, form, square}:{entry:WorldEntry;form:string;square?:boolean}) {
  const {t, busy, computer, step} = e
  const local = !computer
  const path = e.folder || e.parentHint
  const compactSource = square && local && !e.folder && !e.cloning && !!e.room
  const label = e.server?.label || (local ? t('create.local') : t('create.missing'))
  if (inTrialWindow()) return null
  return <div className="nv-entry-tray" data-expanded={e.details||undefined}>
    {!e.details && <div className="nv-entry-foot">
      <Button variant="plain" disabled={busy} className="nv-destination-toggle"
        title={t('create.destination')} aria-expanded={e.details}
        onClick={()=>e.show(!e.details)}>{glyph(local?'computer':'globe',16)}
        <span>{label}</span>{glyph('down',12)}
      </Button>
      {step==='name' && !e.cloning && <label className="nv-git-option" title={t('create.withHistory')}>
        <input type="checkbox" checked={e.git} disabled={busy} onChange={ev=>{e.report('');e.setGit(ev.target.checked)}}/>
        {glyph('branch',15)}{t('create.repo')}<i aria-hidden="true"/>
      </label>}
      {compactSource && step==='name' && <Button variant="plain" className="nv-source-short" disabled={busy}
        aria-label={t('create.clone')} title={t('create.clone')} onClick={()=>e.change('name',true)}>{t('create.cloneShort')}</Button>}
    </div>}
    {e.details && <div className="nv-place-options" role="group" aria-label={t('create.destination')}>
      {[{key:'',label:t('create.local')}, ...e.shelf.computers].map(place=>
        <Button key={place.key} variant="plain" disabled={busy} aria-pressed={computer===place.key}
          onClick={()=>e.chooseComputer(place.key)}>{glyph(place.key?'globe':'computer',16)}<span>{place.label}</span>
          {place.key===computer && glyph('check',15)}</Button>)}
      {e.room && <Button variant="plain" disabled={busy} onClick={()=>{e.show(false);e.room?.shelfAction({kind:'pair'})}}>
        {glyph('plus',16)}<span>{t('create.other')}</span></Button>}
      {step==='name' && local && e.browse &&
        <Button variant="plain" disabled={busy} title={path || t('create.newFolder')} onClick={e.pickParent}>
          {glyph('folder',16)}<span>{path || t('create.newFolder')}</span></Button>}
    </div>}
    {step==='name' && !local && !e.details &&
      <Input form={form} disabled={busy} value={e.folder} aria-label={t('create.newFolder')} title={path||undefined} placeholder={e.parentHint || t('create.remoteParent')}
        onChange={ev=>{e.report('');e.locate(ev.target.value)}}/>}
    {step==='name' && local && (e.folder || e.cloning || !square) && path && !!e.browse && !e.details &&
      <Button variant="plain" className="nv-picked-folder" aria-label={t('create.newFolder')} title={path} onClick={e.pickParent} disabled={busy}>
        {glyph('folder',14)}<span dir="rtl"><bdi>{path}</bdi></span></Button>}
    {step==='name' && e.room && !e.details && !compactSource && <>
      {e.cloning&&<Input form={form} disabled={busy} autoComplete="off" aria-label={t('create.cloneName')} placeholder={cloneName(e.url)||t('create.cloneName')}
        value={e.folderName} onChange={ev=>{e.report('');e.rename(ev.target.value)}}/>}
      <Button className="nv-entry-source" variant="plain" disabled={busy} onClick={()=>e.change('name',!e.cloning)}>
        {glyph(e.cloning?'newProject':'link',15)}
        <span>{t(e.cloning?(busy?'create.cloneBusy':'create.newWorld'):'create.clone')}</span>
      </Button>
    </>}
    {step==='path' && e.review && !e.details && <div className="nv-confirm-folder" role="status">
      {t('create.remoteReview')}<bdi>{e.folder}</bdi>
      <Button variant="plain" disabled={busy} form={form} type="submit">{t('create.openConfirmed')}</Button>
    </div>}
    {e.error && <small role="alert">{e.error}</small>}
  </div>
}

/** Keep the other half live. The two inputs never submit each other's action. */
export function WorldForm({entry:e, square=false}:{entry:WorldEntry;square?:boolean}) {
  const {step, t, busy, computer} = e
  const formId=useId()
  const input=useRef<HTMLInputElement>(null)
  const root=useRef<HTMLDivElement>(null)
  const path=step==='path'
  const naming=step==='name'
  const clone=naming&&e.cloning
  useEntryKeys(root)
  useLayoutEffect(()=>{
    if(busy)return
    const section=root.current
    const target=e.details ? section?.querySelector<HTMLElement>('.nv-place-options [aria-pressed=true]') : input.current
    const focus=target ?? section?.querySelector<HTMLElement>('button')
    focus?.focus({preventScroll:true})
    const tray=section?.querySelector<HTMLElement>('.nv-entry-tray')
    if (tray) {
      if (e.details && target && tray.contains(target)) {
        const option=target.getBoundingClientRect()
        const area=tray.getBoundingClientRect()
        if (option.bottom>area.bottom) tray.scrollTop+=option.bottom-area.bottom+5
        if (option.top<area.top) tray.scrollTop-=area.top-option.top+5
      }
      const shelf=tray.closest('.nv-work-threads')
      const limit=shelf?.getBoundingClientRect().bottom ?? window.innerHeight
      const dy=tray.getBoundingClientRect().bottom-limit
      if(dy>0) (shelf ?? section?.closest('.nv-start-left'))?.scrollBy({top:dy+8,behavior:'instant'})
    } else section?.scrollIntoView({block:'nearest',behavior:'instant'})
  },[step,busy,e.details,clone])
  const field=<form id={formId} className="nv-found-name" aria-label={t(clone?'create.clone':path?'me.project.dialog.open':'create.name')}
      onSubmit={event=>{
        event.preventDefault()
        if(!busy) e.begin(path?'open':'create')
      }}>
    <div className="nv-name-line">
      <Input ref={input} name={clone?'address':path?'path':'title'} disabled={busy} value={clone?e.url:path?e.folder:e.name}
        autoComplete="off" aria-label={t(clone?'create.repoUrl':path?'me.project.dialog.folder':'create.name')}
        placeholder={clone?t('create.repoUrl'):path?t('me.project.dialog.path'):e.suggestion}
        onChange={event=>{e.setReview(false);e.report('');(clone?e.setUrl:path?e.locate:e.setName)(event.target.value)}}/>
      <Button type="submit" variant="plain" className="nv-name-confirm" disabled={busy || (path && !e.folder.trim()) || (clone&&!e.url.trim())}
        aria-label={t(clone?'create.clone':path?'me.project.dialog.open':'me.project.dialog.create')}>{glyph('arrow',16)}</Button>
    </div>
  </form>
  const open=t(computer?'create.openThere':'create.openHere')
  return <div ref={root} className="nv-world-form" data-step={step} data-square={square||undefined} data-entry-zone="" aria-busy={busy}>
    <div className="nv-entry-halves">
      {naming ? field : <Button key="create" variant="plain" data-make="create" disabled={busy} title={t('create.project')}
        aria-label={t('create.project')} onClick={()=>e.change('name')}>{glyph('newProject',17)}<span>{t('create.project')}</span></Button>}
      {e.canOpenFolder && (path ? field : <Button key="open" variant="plain" data-make="open" disabled={busy} title={open}
        aria-label={open} onClick={()=>computer?e.change('path'):e.begin('open')}>{glyph('folder',17)}<span>{open}</span></Button>)}
    </div>
    {(naming || path) && <Destination entry={e} form={formId} square={square}/>}
    {e.error && (step==='project' || inTrialWindow()) && <small role="alert">{e.error}</small>}
  </div>
}
