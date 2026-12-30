import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type MouseEvent } from 'react'
import type { StudioThread, StudioThreads } from '../../protocol/studio-threads.d.ts'
import { type ProjectHeader } from '../tree.tsx'
import { projectLocations, remoteFolders } from '../project-locations.ts'
import type { ProjectRow } from '../projects-api.ts'
import { removalItems, type ProjectAction } from '../ProjectRemoval.tsx'
import { CreateProjectAction } from '../ui/Navigation.tsx'
import { useShelfTransfer } from '../motion/shelf-transfer.ts'
import { WorldForm, type WorldEntry } from '../pages/WorldEntry.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { ShelfTree, useTreePositions, type TreePosition } from './ShelfTree.tsx'
import { useShelfOrder } from './shelf-order.ts'
import { ShelfName, ShelfRow, ThreadRow, ThreadGroup, useRowMenu, saveShelfChoice } from './ShelfRow.tsx'
import { projectIssue } from '../projects-api.ts'
import { saved } from './memory.ts'
import { Button, glyph } from '../ui/primitives.tsx'
import type { nativeRoom } from './native-room.ts'
import { RemoteRow } from './RemoteRow.tsx'
import { words } from './words.ts'
import { progress, waiting, importantThread } from './thread-state.ts'
import './work-modes.css'

type Props = { room:ReturnType<typeof nativeRoom>; index:StudioThreads; narrow:boolean }


/** The label names the current workspace, the accessible name also explains the switch. */
export function WorkMode({room,index,narrow}:Props) {
  const agent=index.agentMode
  const label=agent?words.toHand:words.toAgent
  const approval=index.rows.some(row=>row.id!==index.current && waiting(row))
  return <Button variant="plain" size="sm" className="nv-mode nv-work-modes"
    data-approval={approval||undefined} data-agent={agent} aria-label={label} title={label}
    onClick={()=>room.perspective(!agent)}>
    <span className="nv-mode-icon">{glyph(agent?'chat':'brush',16)}</span>
    {!narrow && <span className="nv-mode-label">{agent?words.agentName:words.handMode}</span>}
  </Button>
}


function keyOf(row:ProjectRow) { return row.directoryId ?? row.root }

function BotShelfRow({bot,active,narrow,room,info,hint}:{
  bot:WorldEntry['shelf']['bots'][number]
  active:boolean
  narrow:boolean
  room:WorldEntry['room']
  info:string
  hint:string
}){
  const [editing,rename]=useState(false)
  const {context,toggle,active:shown,menu}=useRowMenu([
    !bot.group && !!room && {icon:'edit',label:words.renameBot,run:()=>rename(true)},
    !!room && {icon:'settings',label:words.botSettings,run:()=>room.shelfAction({kind:'bot-settings',key:bot.key})},
  ])
  return <div className="nv-bot-line" data-here={active} data-options={shown||undefined} onContextMenu={editing?undefined:context}>
    {editing && !bot.group ? <ShelfName title={bot.label} label={words.renameBot} exit={()=>rename(false)}
      save={name=>{room?.shelfAction({kind:'bot-rename',key:bot.key,name})}}/> : <>
      <Button data-here={active} aria-current={active?'page':undefined}
        variant="plain" className="nv-shelf-place" title={hint} aria-label={bot.server?hint:bot.label}
        onClick={()=>room?.shelfAction({kind:'bot',key:bot.key})}>
        <span className="nv-bot-face">{bot.group?glyph('assistant',16):Array.from(bot.label)[0]||glyph('assistant',16)}</span>
        {!narrow&&<span className="nv-place-text"><strong>{bot.label}</strong>{info&&<small>{info}</small>}</span>}
        {!narrow&&bot.state&&<span className="nv-work-signal"><i data-state={bot.state}/>{progress[bot.state]}</span>}
      </Button>
      {!narrow&&room&&<ActionButton className="nv-slot-menu" action="more" label={bot.label+' · '+words.botActions} hit={24} aria-expanded={shown} onClick={toggle}/>}
      {menu}
    </>}
  </div>
}

type ShelfProps = {
  entry:WorldEntry
  index:StudioThreads
  narrow:boolean
  manage():void
  remove:ProjectAction
  root():void
  children:(folds:TreePosition,header?:ProjectHeader)=>ReactNode
}

type Filter='any'|'working'|'remote'

/** Clicking a project should keep the same row under the pointer when an empty thread folds away. */
function useShelfPosition(selected:string|undefined,mode:boolean,step:WorldEntry['step'],thread:string|null){
  const place=useRef<HTMLDivElement>(null)
  const intent=useRef<{project:string;top:number;scroll:number}>()
  const remember=(event:MouseEvent<HTMLElement>)=>{
    const title=event.target instanceof Element && event.target.closest('.nv-shelf-place')?.closest<HTMLElement>('.nv-threads-title')
    const project=title && title.closest<HTMLElement>('section[data-project]')?.dataset.project
    intent.current=title && project && title.dataset.active!=='true'
      ?{project,top:title.getBoundingClientRect().top,scroll:event.currentTarget.scrollTop}:undefined
  }
  useLayoutEffect(()=>{
    const owner=place.current
    if(step||!owner||!selected)return
    const box=owner.querySelector('.nv-work-threads')
    const row=box?.querySelector<HTMLElement>('section[data-here=true] .nv-threads-title[data-active=true]')
    if(!box||!row)return
    const aim=intent.current
    intent.current=undefined
    if(aim&&aim.project===row.closest<HTMLElement>('section[data-project]')?.dataset.project && box.scrollTop===aim.scroll){
      box.scrollTop+=row.getBoundingClientRect().top-aim.top
    }
    const bounds=box.getBoundingClientRect()
    const head=row.getBoundingClientRect()
    // A click on a project keeps that exact row still, even if opening the list
    // reveals a conversation below the fold. Restore the thread on other arrivals.
    const active=mode&&thread&&!aim?row.closest('section[data-project]')?.querySelector('.nv-work-thread[aria-current]')?.getBoundingClientRect():undefined
    const top=active && active.bottom-head.top>bounds.height-12?active.top:head.top
    const bottom=active?.bottom??head.bottom
    if(bottom>bounds.bottom)box.scrollTop+=bottom-bounds.bottom+5
    else if(top<bounds.top)box.scrollTop+=top-bounds.top-5
  },[selected,mode,step,thread])
  return {place,remember}
}

/** The folder, its conversations and the active file tree share one stable slot. */
export function WorkThreads({entry:e,index,narrow,manage,remove,root,children}:ShelfProps) {
  const {room,step,shelf,t,active}=e
  const [open,setOpen]=useState<ReadonlyMap<string,boolean>>(()=>new Map())
  const [newDoc,writing]=useState<string>()
  const [hideBots,bots]=useState(false)
  const [hidden,hide]=useState(false)
  const [filter,show]=useState<Filter>('any')
  const [grouped,group]=useState(()=>saved('noven.shelf.by-host')==='1')
  const groups=useMemo(()=>{
    const byProject=new Map<string,StudioThread[]>()
    for(const thread of index.rows){
      const group=byProject.get(thread.directoryId)
      if(group)group.push(thread)
      else byProject.set(thread.directoryId,[thread])
    }
    for(const rows of byProject.values())rows.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
    return byProject
  },[index.rows])
  const projects=e.projects.filter(row=>!row.misc || row.root===active || !!row.directoryId && groups.has(row.directoryId))
  const current=projects.find(row=>row.root===active)
  const local=!shelf.visiting && !shelf.chosenBot
  const selected=shelf.visiting?.key ?? (local && current ? keyOf(current) : undefined)
  const agent=!!room && index.agentMode && !!(active || shelf.visiting)
  const locations=projectLocations(projects)
  const remotes=shelf.visiting&&!shelf.places.some(p=>p.key===shelf.visiting?.key)?[...shelf.places,shelf.visiting]:shelf.places
  const entries=[
    ...projects.map(row=>({key:keyOf(row),row,host:'local',label:t('create.local')})),
    ...remotes.map(place=>({key:place.key,place,host:place.computer??place.origin??place.key,label:place.server})),
  ]
  const remoteHints=remoteFolders(remotes)
  const folders=useTreePositions()
  const parents=useMemo(()=>{
    const families=new Map<string,string>()
    const ids=new Set(e.projects.map(keyOf))
    for(const row of e.projects){
      const parent=row.directoryId&&saved('noven.shelf.parent.'+row.directoryId)
      if(parent&&ids.has(parent))families.set(keyOf(row),parent)
    }
    return families
  },[e.projects])
  const order=useShelfOrder(entries.map(r=>r.key),saveShelfChoice,grouped?new Map(entries.map(r=>[r.key,r.host])):undefined,parents,remotes)
  function setFilter(value:Filter){hide(false);show(value)}
  const filterMenu=useRowMenu([
    {icon:filter==='any'?'check':'folder',label:words.everything,run:()=>setFilter('any')},
    {icon:filter==='working'?'check':'pulse',label:words.workOnly,run:()=>setFilter('working')},
    {icon:filter==='remote'?'check':'globe',label:words.awayOnly,run:()=>setFilter('remote')},
    {icon:grouped?'check':'computer',label:words.groupByHost,run:()=>{
      if(!saveShelfChoice('noven.shelf.by-host',grouped?'':'1'))return
      group(!grouped)
      hide(false)
    }}
  ])
  const places=entries.filter(item=>{
    if(filter==='remote')return 'place' in item
    if(filter==='working'){
      if('place' in item)return !!item.place.state && importantThread([{state:item.place.state}])
      return !!item.row.directoryId && importantThread(groups.get(item.row.directoryId)??[])
    }
    return true
  }).sort((a,b)=>(grouped?a.label.localeCompare(b.label)||a.host.localeCompare(b.host):0)||order.compare(a.key,b.key))
  const sections=[words.pinnedPlaces,words.usualPlaces,words.otherPlaces]
  const showNames=places.some(p=>order.section(p.key)===1)||places.filter(p=>order.marked(p.key)).length>1
  const making=step==='project'||step==='name'||step==='path'
  const {place,remember}=useShelfPosition(selected,agent,step,index.current)
  // Opening a project reveals its own list. Only an explicit disclosure persists after leaving it.
  useEffect(()=>{if(selected)hide(false)},[selected])
  useEffect(()=>{
    if(making){hide(false);show('any')}
    if(step==='assistants')bots(false)
    if(step==='choose'||step==='assistants')place.current?.querySelector<HTMLElement>('.nv-split button')?.focus()
  },[step,making,place])
  const carry=useShelfTransfer(place,step)
  const plus=(bot:boolean)=>{
    const opened = bot ? step==='assistants' : making
    return !narrow && <ActionButton action={bot?'addBot':'addWorld'} hit={28} aria-expanded={opened}
      onClick={event=>{
        if(opened){e.change(undefined);return}
        carry(event.currentTarget)
        e.change(bot?'assistants':'project')
      }}/>
  }
  return <div ref={place} className="nv-shelf" data-step={step}>
    {agent && local && current && children(folders(keyOf(current)))}
    <CreateProjectAction t={t} narrow={narrow} active={!!step} open={step==='choose'}
      onClick={()=>e.change(step ? undefined : 'choose')}
      onChoose={(section,button)=>{carry(button);e.change(section)}}/>
    <nav className="nv-work-threads" onClickCapture={remember} aria-label={t('create.library')}>
      {!narrow && <div data-entry-zone="" className="nv-shelf-group" data-slot="assistants">
        <div className="nv-shelf-head">
          <Button variant="plain" aria-expanded={!hideBots} onClick={()=>bots(!hideBots)}>{t('create.bots')}{glyph(hideBots?'right':'down',12)}</Button>{plus(true)}
        </div>
        {step==='assistants'&&<div className="nv-split">
          <Button variant="plain" onClick={e.bot}>{glyph('plus',14)}{t('create.bot')}</Button>
          {room&&shelf.bots.filter(bot=>!bot.group).length>=2?
            <Button variant="plain" onClick={()=>{e.change(undefined);room.shelfAction({kind:'new-group'})}}>{t('create.room')}</Button>:
            <Button variant="plain" onClick={()=>{e.change(undefined);if(room)room.settings('bots');else e.configure()}}>{t('create.group')}</Button>}
        </div>}
      </div>}
      {(!hideBots||narrow)&&shelf.bots.map(bot=>{
        const info=[bot.group?t('create.joined'):undefined,bot.server].filter(Boolean).join(' · ')
        const hint=[bot.label,info,bot.state&&progress[bot.state]].filter(Boolean).join(' · ')
        return <BotShelfRow key={bot.key} bot={bot} active={shelf.chosenBot===bot.key} narrow={narrow} room={room} info={info} hint={hint}/>
      })}
      {(!narrow || making) && <div data-entry-zone="" className="nv-shelf-group" data-slot="project">
        {!narrow && <div className="nv-shelf-head">
          <Button variant="plain" aria-expanded={!hidden} onClick={()=>hide(!hidden)}>
            {filter==='working'?words.workOnly:filter==='remote'?words.awayOnly:t('create.projects')}{glyph(hidden?'right':'down',12)}
          </Button>
          <ActionButton action="projectFilter" hit={24} aria-expanded={filterMenu.active} aria-pressed={filter!=='any'||grouped}
            onClick={filterMenu.toggle}/>{filterMenu.menu}
          {plus(false)}
        </div>}
        {making && <WorldForm entry={e}/>}
      </div>}
      <div className="nv-project-stack" hidden={!narrow&&hidden}>{places.map((item,i)=>{
        const id=item.key
        const neighbor=(at:number)=>{
          const other=places[at]
          if(!other||grouped&&other.host!==item.host||order.section(other.key)!==order.section(id))return
          return other.key
        }
        const controls={narrow,order,above:neighbor(i-1),below:neighbor(i+1)}
        const prev=places[i-1]
        const split=grouped ? prev?.host!==item.host : showNames&&(!prev||order.section(prev.key)!==order.section(id))
        const heading=split&&!narrow&&<div className="nv-host-name">{grouped?item.label:sections[order.section(id)]}</div>
        if('place' in item)return <RemoteRow key={id} entry={e} place={item.place} agent={agent} narrow={narrow}
          info={[item.label,remoteHints.get(id)].filter(Boolean).join(' · ')} heading={heading} controls={{...controls,select:()=>room?.shelfAction({kind:'remote-place',key:id})}}/>
        const {row}=item
        const base=active===row.root
        const here=local && base
        const threads=(row.directoryId && groups.get(row.directoryId))||[]
        const shown=threads.filter(row=>!row.archived || index.current===row.id)
        const status=importantThread(threads)
        const activeThread=status??shown.find(row=>row.draft && row.id!==index.current)
        const show=open.get(id)??here
        const parent=parents.has(id)&&projects.find(p=>keyOf(p)===parents.get(id))
        const directory=parent?words.checkoutOf+' · '+parent.title:locations.get(row.root) ?? (remotes.some(p=>p.title===row.title)?t('create.local'):undefined)
        const branch=threads.find(thread=>thread.id===index.current)?.branch??threads.find(thread=>thread.branch)?.branch
        const location=[directory,branch!==row.title&&branch].filter(Boolean).join(' · ')
        const title=[row.title,location,row.missing?t('create.missing'):null].filter(Boolean).join(' · ')
        const address=row.directoryId
        const tree=here&&!agent&&!narrow
        const home=()=>{
          if(row.missing)return
          if(base){room?.shelfAction({kind:'local-place'});return root()}
          void e.desk.open(row)
        }
        const create=async()=>{
          if(narrow)e.expand()
          if(agent && address){
            setOpen(old=>new Map(old).set(id,true))
            room?.openThread(address,null)
            return
          }
          if(!here){
            if(base)room?.shelfAction({kind:'local-place'})
            else await e.desk.open(row)
          }
          const selected=e.desk.projectFocus.getSnapshot()
          if(selected?.root===row.root&&selected.directoryId===address)writing(id)
        }
        const header=(opened?:boolean,toggle?:()=>void)=><><ShelfRow {...controls}
          extra={{items:()=>removalItems(row),select:key=>remove(key,row)}}
          id={id} name={row.title} info={location} detailIcon={!directory&&branch?'branch':undefined} hint={title+' · '+row.root} active={here} tree={tree}
          state={status?.state??(activeThread?'draft':undefined)}
          signalOnly={!!activeThread&&!shown.includes(activeThread)}
          attention={address&&activeThread&&!row.missing?()=>room?.openThread(address,activeThread.id):undefined}
          select={home} disabled={row.missing} opened={opened} toggle={toggle} searchTree={tree}
          {...(!row.missing&&!row.misc&&{rename:async(value:string)=>{
            try{await e.desk.renameProject(row.root,value)}
            catch(error){throw new Error(projectIssue(t,error))}
          }})}
          create={row.missing||agent&&!address?undefined:{
            action:agent?'newConversation':'newShelfDocument',run:()=>void create()
          }}/>
          {tree&&newDoc===id&&<ShelfName title="" label={t('spatial.hall.newDoc')} suggestion={t('spatial.hall.newDoc')}
            exit={()=>writing(undefined)} save={async name=>{
              try{await e.desk.newDocument(row.root,name)}
              catch(error){throw new Error(projectIssue(t,error))}
            }}/>}
          </>
        const hasThreads=!!room&&agent&&!row.missing&&!!shown.length&&!narrow
        const folds=folders(id)
        const otherTree=!agent&&!here&&!narrow&&!row.missing&&!!row.directoryId
        const toggle=otherTree?()=>folds.setRootOpen(!folds.root):hasThreads?()=>setOpen(old=>new Map(old).set(id,!show)):undefined
        return <section key={id} data-here={here} aria-label={title} data-own-tree={here&&!agent||undefined} data-child={!!parent&&!narrow&&!split&&order.section(id)===order.section(keyOf(parent))||undefined} data-project={row.root}>
          {heading}
          {here&&!agent&&children(folds,tree?header:undefined)}
          {!tree&&header(otherTree?folds.root:hasThreads&&show,toggle)}
          {otherTree&&folds.root&&<ShelfTree initial={e.desk.peekTree(row.root)} root={row.root} folds={folds} t={t}
            open={entry=>void e.desk.open(row,entry)}/>}
          {room&&hasThreads&&show&&<ThreadGroup current={shown.findIndex(row=>row.id===index.current)}>{shown.map(thread=>
            <ThreadRow key={thread.id} room={room} row={thread} current={index.current===thread.id}/>)}</ThreadGroup>}
        </section>
      })}</div>
      {!narrow&&!places.length&&filter!=='any'&&<small>{t('create.empty')}</small>}
    </nav>
  </div>
}
