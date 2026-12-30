import { projectDrafts, type DraftAddress } from './document-shelf.ts'
import { NativeHints } from '../ui/NativeHints.tsx'
import { PlayerDialog, type Navigate } from './LivePlayers.tsx'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ActionBar, ActionButton, actionItem } from '../ui/Actions.tsx'
import { command, type ActionName } from '../ui/action-locales.ts'
import { Menu, type MenuEntry } from '../ui/primitives.tsx'
import { ACTION_CSS } from '../styles/actions.ts'
import type { DeskContext, DeskTools, SpatialHostPayload } from './spatial-bridge.ts'

type Tools=Omit<DeskTools,'kind'|'cap'>
type Recovery = {
  directoryId: string | undefined
  recover: (draft: DraftAddress) => void
}
type ToolbarProps=Tools & Partial<Recovery> & {
  project:boolean
  disabled?:boolean
  frame?:HTMLIFrameElement
  run:(id:ActionName)=>void
}
type Anchor={menu:'create'|'more'|'arrange';node:HTMLButtonElement}

function entries(menu:Anchor['menu'],p:ToolbarProps,drafts:readonly DraftAddress[]): MenuEntry[]{
  const layout=[actionItem('fit'),actionItem(p.history??'undo',{disabled:!p.history}),actionItem('reset')]
  if(menu==='create') return [actionItem('theme'),actionItem('folder'),actionItem('note')]
  if(menu==='arrange') return layout
  const items:MenuEntry[]=[]
  if(!p.project){
    if(!p.expanded)items.push(actionItem('addDesk'))
    items.push(actionItem('arrange'),...layout,{type:'separator',id:'after-layout'})
  }
  if(p.project&&p.history&&!p.undo)items.push(actionItem(p.history))
  items.push(actionItem('import'),actionItem('refresh'),actionItem('trash'))
  if(p.running>0)items.push(actionItem('running',{label:`${command('running').label} (${p.running})`}))
  if (drafts.length) {
    const counts = new Map<string, number>()
    for (const { path } of drafts) counts.set(path, (counts.get(path) ?? 0) + 1)
    const rows = drafts.map(({path, fileId, when}) => actionItem('documentDrafts', {
      id:'draft.'+fileId,
      label:(counts.get(path) ?? 0) > 1 ? path+' · '+new Date(when).toLocaleString() : path
    }))
    const action = actionItem('documentDrafts')
    items.push(rows.length===1
      ? {...rows[0]!, label:command('documentDrafts').label+' · '+drafts[0]!.path}
      : {...action, submenu:rows})
  }
  return items
}

/**
 * [设计意图] 画布的手感留在原来的画布，按钮和菜单和窗口共用。
 * 按钮实际挂在画布导航栏中，菜单由主窗口定位。两个文档间只换算一次坐标，
 * 免得小画布裁掉选项。原件、整理历史和动作校验仍归当前工作台，换页后不沿用旧目标。
 */
export function DeskControls(p:ToolbarProps){
  const [anchor,setAnchor]=useState<Anchor>()
  const [tree,setTree]=useState(false)
  const [backups,showBackups]=useState<{ owner:string; list:readonly DraftAddress[] }>()
  const owner=anchor?.menu==='more' && p.recover && !p.disabled ? p.directoryId : undefined
  useEffect(()=>{
    if(!owner){showBackups(undefined);return}
    let active=true
    void projectDrafts(owner).then(list=>{if(active)showBackups({owner,list})})
    return ()=>{active=false}
  },[owner])
  const drafts=owner && backups?.owner===owner ? backups.list : []
  useEffect(()=>{
    const main=document.querySelector('.nv-window')
    if(!main)return
    const sync=()=>setTree(main.hasAttribute('data-agent')||main.hasAttribute('data-narrow'))
    const observer=new MutationObserver(sync)
    observer.observe(main,{attributes:true,attributeFilter:['data-agent','data-narrow']})
    sync()
    return ()=>observer.disconnect()
  },[])
  const {project,expanded,run,frame,disabled}=p
  const search=frame?.contentDocument?.getElementById('desk-search')
  useEffect(()=>{
    const doc=frame?.contentDocument
    if(disabled){setAnchor(undefined);return}
    if(!doc||!anchor)return
    const outside=(event:Event)=>{
      if(!anchor.node.contains(event.target as Node))setAnchor(undefined)
    }
    // 按钮菜单跟随真实按钮。滚动通知可能比点击更晚抵达，不能将其视为点了空处。
    // 只有下方按固定坐标打开的右键菜单才随画布滚动关闭。
    doc.addEventListener('pointerdown',outside,true)
    return ()=>doc.removeEventListener('pointerdown',outside,true)
  },[anchor,frame,disabled])
  function toggle(menu:Anchor['menu'],node:HTMLButtonElement){
    setAnchor(prev=>prev?.menu===menu ? undefined:{menu,node})
  }
  function choose(id:string){
    const draft=drafts.find(entry=>'draft.'+entry.fileId===id)
    if(draft){ setAnchor(undefined); p.recover?.(draft); return }
    const item=anchor && entries(anchor.menu,p,drafts).find(item=>item.id===id)
    if(!item || 'type' in item || item.disabled) return
    setAnchor(undefined)
    run(item.id as ActionName)
  }
  const find=<ActionButton disabled={disabled} action="search" className="orb-btn" onClick={()=>run('search')}/>
  const all=<ActionBar className="nv-desk-actions">
    {tree?<ActionButton disabled={disabled} action="showTree" data-noven-tree="end" onClick={event=>window.dispatchEvent(new CustomEvent('noven:show-tree',{detail:event.currentTarget}))}/>:!project&&expanded?<ActionButton disabled={disabled} action="addDesk" onClick={()=>run('addDesk')}/>:null}
    {project?<ActionButton disabled={disabled} action={p.undo?'undo':'arrange'} aria-keyshortcuts="Shift+F10"
      onContextMenu={e=>{e.preventDefault();toggle('arrange',e.currentTarget)}}
      onClick={()=>run(p.undo?'undo':'arrange')}/>:null}
    <ActionButton disabled={disabled} action="more" aria-expanded={anchor?.menu==='more'} aria-haspopup="menu"
      onClick={e=>toggle('more',e.currentTarget)}>
      {p.running>0&&<span className="nv-live-count">{p.running}</span>}
    </ActionButton>
  </ActionBar>
  return <>
    {!project&&!expanded&&(search?createPortal(find,search):find)}
    {all}
    {!project&&<ActionButton disabled={disabled} action={expanded?'foldSky':'expandSky'}
      onClick={()=>run(expanded?'foldSky':'expandSky')}/>}
    {anchor && !disabled && <Menu open compact portal autoFocus align="end" anchor={null} anchorElement={anchor.node}
      getAnchorRect={()=>{
        const parent=frame?.getBoundingClientRect()
        const box=anchor.node.getBoundingClientRect()
        return new DOMRect(box.left+(parent?.left??0),box.top+(parent?.top??0),box.width,box.height)
      }}
      items={entries(anchor.menu,p,drafts)} onClose={()=>setAnchor(undefined)} onSelect={choose}/>}
  </>
}

function contextEntries(context:DeskContext): MenuEntry[]{
  if(context.target==='cell'){
    const items:MenuEntry[]=[actionItem('addSticker')]
    if(context.paste)items.push({type:'separator',id:'clipboard'},actionItem('pasteCopy'),actionItem('pasteLink'))
    return items
  }
  if(context.target==='avatar') return [actionItem('viewAvatar'),actionItem('changeAvatar'),actionItem('removeAvatar')]
  const sky:MenuEntry[]=[actionItem(context.peek?'shrinkSky':'peekSky'),actionItem('changeSky')]
  if(!context.avatar)sky.push(actionItem('addAvatar'))
  sky.push(actionItem('resetSky'))
  if(context.demote)sky.push({type:'separator',id:'room'},actionItem('demote'))
  return sky
}

interface Props extends Recovery {
  context:DeskContext|undefined
  closeContext:()=>void
  tree: WorkspaceSnapshot|undefined
  navigate:Navigate
  frame:HTMLIFrameElement
  board:SpatialHostPayload
  root:string
  disabled:boolean
  state:DeskTools & {scope:string}
}
export function DeskToolbar({directoryId,recover,frame,board,tree,root,state,disabled,navigate,context,closeContext}:Props){
  const [players,showPlayers]=useState(false)
  const doc=frame.contentDocument
  const host=doc?.getElementById('desk-actions')
  useEffect(()=>{
    if(!context||!doc)return
    if(disabled||state.cap!==context.cap){closeContext();return}
    doc.addEventListener('pointerdown',closeContext,true)
    doc.addEventListener('scroll',closeContext,true)
    return ()=>{
      doc.removeEventListener('pointerdown',closeContext,true)
      doc.removeEventListener('scroll',closeContext,true)
    }
  },[context,doc,disabled,state.cap,closeContext])
  if(!host || !doc || state.scope!==board.scopeId)return null
  const run=(id:ActionName,cell?:DeskContext['cell'])=>id==='running'?showPlayers(true):frame.contentWindow?.postMessage({
    type:'NOVEN_SPATIAL_TOOL',projectRoot:root,scope:state.scope,cap:state.cap,id,cell,
  },window.location.origin)
  return <>
    {!disabled&&context&&state.cap===context.cap&&<Menu open autoFocus compact portal anchor={null}
      getAnchorRect={()=>{
        const box=frame.getBoundingClientRect()
        return new DOMRect(box.left+context.x,box.top+context.y,0,0)
      }}
      items={contextEntries(context)} onClose={closeContext} onSelect={id=>{
        closeContext()
        if(contextEntries(context).some(item=>!('type' in item)&&item.id===id))
          run(id as ActionName,context.cell)
      }}/>}
    {players&&<PlayerDialog frame={frame} tree={tree} room={board.folderPath??null} navigate={navigate} close={()=>showPlayers(false)}/>}
    {!disabled&&<NativeHints doc={doc}/>}
    {createPortal(<style>{ACTION_CSS}</style>,doc.head)}
    {createPortal(<DeskControls key={JSON.stringify([state.scope,state.cap])}
      directoryId={directoryId} recover={recover} disabled={disabled} project={board.viewMode!=='theme-room'} frame={frame} {...state} run={run}/>,host)}
  </>
}
