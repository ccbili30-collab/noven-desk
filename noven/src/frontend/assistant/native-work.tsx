import { useContext, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import { isTextEditableKind, classifyWorkspaceFile } from 'noven-ledger/workspace-board'
import type { StudioActivity, Work, FileChange } from '../../protocol/studio-work.d.ts'
import type { Desk } from '../desk.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { Modal, Button, glyph } from '../ui/primitives.tsx'
import { notifyUndo } from '../ui/interact.tsx'
import { shareWorkSpots } from './work-spots.ts'
import { useOperation } from './work-operation.ts'
import { WorkProblem,type ProblemLocation } from './work-problem.tsx'
import { issueText, words, workVerbs, studioCopy as copy, isScreenshotName } from './words.ts'
import type { nativeRoom } from './native-room.ts'
import { currentFile,workOn } from './work-targets.ts'
import { markTargets } from './native-targets.ts'
import { WorkScene } from './work-scene.tsx'
import { changesInContext } from './change-fragment.ts'
import './native-work.css'

type Props = { room: ReturnType<typeof nativeRoom>; desk: Desk; root:string }

function describePaths(action:string, paths:string[]) {
  const more=paths.length>1 ? '+'+(paths.length-1) : ''
  return [action,paths[0]?.split('/').at(-1),more].filter(Boolean).join(' ')
}

function describePicture(paths:string[], done = false) {
  const file = paths[0]?.split('/').at(-1)
  const verb = isScreenshotName(file)
    ? (done ? copy.seenScreenshot : copy.inspectScreenshot)
    : (done ? copy.seenPicture : copy.inspectPicture)
  return describePaths(verb, paths)
}

function description(work:Work, cue:ReturnType<typeof useOperation>) {
  if (work.stopping) return workVerbs.stopping
  if (work.waiting) return words.question
  if (work.working) {
    if (work.phase) return workVerbs[work.phase]
    const step = work.step
    if (!step || step.failed) {
      if ((cue?.action==='read' || cue?.action==='picture') && cue.outcome==='completed' && work.read?.id===cue.id)
        return work.read.media === 'image' || cue.action === 'picture'
          ? describePicture(work.read.paths, true)
          : describePaths(copy.justRead,work.read.paths)
      return cue?.label ?? words.waiting
    }
    if(step.desk)return copy[step.desk]
    if(step.media === 'image' || cue?.action === 'picture') return describePicture(step.paths)
    return describePaths(cue?.id===step.id ? cue.label : copy[step.action],step.paths)
  }
  if(work.end) return copy[work.end]
  if(work.edits.length) return copy.changed
  return work.reply
}

function Revision({row,side}:{row:FileChange;side:'before'|'after'}) {
  const lines=changesInContext(row.lines).filter(line=>line.kind!==(side==='before'?'add':'del'))
  return <section>
    <h3>{copy[side]}</h3>
    {!lines.length ? <span>—</span> : lines.map((line,i)=>
      <div key={i} data-line={line.kind}>{line.kind==='gap'?'…':
        line.before || line.after ? <>{line.before}<mark>{line.text}</mark>{line.after}</> : line.text||'\n'}</div>)}
  </section>
}

function Compare({room,desk,activity,selected,setSelected,cancel}:Props & {
  activity:StudioActivity;selected:FileChange;setSelected:(path:string)=>void;cancel:()=>void
}) {
  const {work,root}=activity
  const source=desk.tree.hooks.tree
  const tree=useSyncExternalStore(source.subscribe,source.getSnapshot)
  const row=tree?.scope===root ? workspaceIndex(tree).byPath.get(selected.path):undefined
  const original=selected.original
  const available=!!row && !!original && currentFile(selected,row)
  const close=()=>setSelected('')
  const act=(edit:boolean)=>{
    if (!available || !original || !row || !row.fileId || desk.projectFocus.getSnapshot()?.root!==root) return
    if (edit) {
      if(!room.correct(activity,selected.id,row.path,row.fileId,original.revision)) {
        notifyUndo({text:copy.invalid})
        return
      }
      close()
      return
    }
    // The modal releases its hold on the canvas before the navigation can be delivered.
    flushSync(close)
    desk.tree.openDoc(row.path,row.title,row.fileId)
  }
  return <Modal open title={copy.compare} closeLabel={words.close} onClose={cancel} className="nv-revisions"
    footer={<>
      <Button onClick={()=>{close();room.act('show',activity)}}>{copy.opened}</Button>
      {available && isTextEditableKind(classifyWorkspaceFile(row.path)) &&
        <Button variant="outline" onClick={()=>act(false)}>{copy.current}</Button>}
      {available && <Button variant="accent" onClick={()=>act(true)}>{copy.next}</Button>}
    </>}>
    {work.edits.length>1 && <div className="nv-change-list">{work.edits.map(edit=>
      <Button key={edit.path} size="sm" aria-pressed={edit===selected} title={edit.path}
        onClick={()=>setSelected(edit.path)}>{edit.path}</Button>)}</div>}
    <div className="nv-changed-path"><span>{copy[selected.changeKind]}</span>{selected.path}</div>
    {selected.lines.length ? <div className="nv-compare-columns">
      <Revision row={selected} side="before"/><Revision row={selected} side="after"/>
    </div> : <p>{copy.noText}</p>}
    {(selected.clipped || !selected.lines.length) && <p>{copy.more}</p>}
    {!available && selected.changeKind!=='deleted' && <p>{copy.history}</p>}
  </Modal>
}

function WorkBadge({room,desk,root,activity}:Props & {activity:StudioActivity}){
  const {work}=activity
  const [path,select]=useState('')
  const [reason,explain]=useState<ProblemLocation>()
  const fold=useCallback(()=>explain(undefined),[])
  const issue=work.problem
  const cite=(name:string)=>{
    const current=desk.tree.hooks.tree.getSnapshot()
    const row=current?.scope===root ? workspaceIndex(current).byPath.get(name):undefined
    const source=work.step?.originals?.find(ref=>ref.path===name)?.file
    if(!row?.fileId || source?.fileId!==row.fileId || row.mtime!==source.mtime ||
      row.hidden || !room.diagnose(activity,name))notifyUndo({text:copy.invalid})
  }
  const scene=useContext(WorkScene)
  const dismissed=scene?.dismissed
  const view=useSyncExternalStore(room.view.subscribe,room.view.getSnapshot)
  const latest=work.edits[0]
  const selected=work.edits.find(edit=>edit.path===path)
  const since = useSyncExternalStore(room.display.subscribe,room.display.getSnapshot)
  const cue=useOperation(work,since)
  const text=description(work,cue)
  const busy=work.working||work.waiting
  const restore=useRef(false)
  const compare=useCallback((next:string)=>{
    if (next && room.view.getSnapshot().compact) {
      restore.current=true
      room.act('inspect',activity)
    }
    select(next)
  },[room,activity])
  const cancel=()=>{
    select('')
    if(restore.current)room.act('write',activity)
    restore.current=false
  }
  const open=()=>room.act('show',activity)
  useEffect(()=>{
    if(!scene || (dismissed && !work.problem))return
    // While following, the active pointers replace per-card action buttons. Keep the originals lit.
    return markTargets(view.following ? scene.contacts : scene.targets,target=>{
      const {step,waiting}=workOn(work,target)
      return target.light==='failed'?issueText.cause:waiting ? copy.review : step ? copy[step.action] : copy.mark
    },(target,button)=>{
      if(target.light==='failed'){
        if(work.problem)explain({item:work.problem.item,path:target.path,button})
        return
      }
      if(workOn(work,target).waiting){scene.review();return}
      if(!target.active)return compare(target.path)
      const current=desk.tree.hooks.tree.getSnapshot()
      const row=current?.scope===root ? workspaceIndex(current).byPath.get(target.path):undefined
      if(!row?.fileId || row.fileId!==scene.targets.get(target.path)?.fileId)return
      desk.tree.openDoc(row.path,row.title,row.fileId)
    },view.following)
  },[scene,work,dismissed,compare,desk,root,view.following])
  useEffect(()=>{
    if (scene && room.activity.current.getSnapshot() === activity)
      room.presence.reflect(activity,scene.targets,scene.dismissed,since,!view.visible && (!!view.edge || view.compact))
  },[room,scene,activity,since,view.edge,view.visible,view.compact])
  useEffect(()=>{
    if(view.managedStatus && scene)return shareWorkSpots(room,activity,scene.contacts)
  },[room,activity,scene,view.managedStatus])
  const details=issue && reason?.item===issue.item && <WorkProblem work={work} desk={desk} root={root} location={reason} close={fold} history={()=>room.act('record',activity)} cite={cite}/>
  const comparison=selected && <Compare room={room} desk={desk} root={root} activity={activity}
    selected={selected} setSelected={select} cancel={cancel}/>
  const canWatch=work.watchCount!==undefined && (busy || work.watchCount>0) && !work.waiting && !work.stopping
  const watchLabel=busy?copy.follow:copy.followAgain
  const watch=(button:HTMLButtonElement)=>{
    const path=work.step?.paths[0] ?? (cue?.id===work.read?.id?work.read?.paths[0]:undefined) ?? latest?.path
    const rect=button.getBoundingClientRect()
    const origin=room.presence.origin(path?scene?.targets.get(path):undefined)
    room.act('follow',activity,origin ?? {x:rect.left+rect.width/2,y:rect.top+rect.height/2})
  }
  if (view.managedStatus || view.following || (dismissed && !busy)) return <>{details}{comparison}</>
  // Ordinary AI replies stay in the conversation panel; only surface waiting/problem/follow/diff capsules on canvas.
  const isOrdinaryReply = !canWatch && !busy && !work.end && !issue && !work.waiting && !latest
  if (isOrdinaryReply) return null
  if(!canWatch && (work.waiting && scene?.promptInView && !selected || (!text && !issue) || (!busy && !latest && view.visible && !issue)))return null
  // The resting strip owns generic progress, stop and reception. Only surface actionable work here.
  if(!canWatch && view.edge && !latest && !work.end && !issue && !work.waiting && (!busy || !cue)) return null
  const primary=!canWatch && latest && !busy && !work.end && !issue
  return <>
    {details}
    <div className="nv-native-work" data-follow={canWatch} data-compact={view.compact} data-wait={work.waiting}
      data-active={busy} data-error={!!work.end} data-problem={!!issue} role="group" aria-label={words.message}>
      <Button variant="plain" className="nv-work-link" aria-label={canWatch?watchLabel:issue?issueText.cause:primary ? copy.compare : copy.opened}
        onClick={canWatch?(event)=>watch(event.currentTarget):issue?(event)=>explain({item:issue.item,button:event.currentTarget}):primary?()=>compare(latest.path):open}
        title={canWatch?watchLabel:issue?issueText.cause:primary?latest.path:text}>
        <i className="nv-work-sign" key={cue?.id ?? 'assistant'} data-operation={cue?.action}
          data-outcome={cue?.outcome}>{glyph(issue?'alert':cue?.icon ?? (work.waiting?'clock':'assistant'))}</i>
        <span aria-live="polite">{canWatch ? (busy?text:copy.followAgain) : issue?issueText.cause:primary ? latest.path.split('/').pop() : text}</span>
        {canWatch && <small>{busy ? copy.followNow : work.watchCount}</small>}
        {primary && (work.edits.length>1 ? <b>+{work.edits.length-1}</b> : <small>{text}</small>)}
      </Button>
      {canWatch && issue && <Button variant="plain" onClick={event=>explain({item:issue.item,button:event.currentTarget})}>{issueText.cause}</Button>}
      {latest && !primary && !canWatch && <ActionButton action="sideBySide" label={copy.compare} onClick={()=>compare(latest.path)}/>}
      {work.canStop && !view.edge && !view.visible && !(canWatch && view.compact) && <ActionButton action="stop" onClick={()=>room.act('stop',activity)}/>}
      {!busy && <ActionButton action="close" label={canWatch?copy.watchEnd:copy.dismiss} onClick={()=>scene?.dismiss()}/>}
    </div>
    {comparison}
  </>
}

export function NativeWork(props:Props) {
  const source=props.room.activity.current
  const state=useSyncExternalStore(source.subscribe,source.getSnapshot)
  if (!state || props.root!==state.root) return null
  return <WorkBadge key={state.session+'-'+state.work.turn} {...props} activity={state}/>
}
