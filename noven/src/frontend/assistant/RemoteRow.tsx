import { useEffect, useState } from 'react'
import type { RemoteLocation, ShelfRequest } from '../../protocol/studio-shelf.d.ts'
import type { WorldEntry } from '../pages/WorldEntry.tsx'
import { ShelfRow, ThreadGroup, type PlaceControls } from './ShelfRow.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { Button, glyph } from '../ui/primitives.tsx'
import { words } from './words.ts'
import { importantThread, progress, rank } from './thread-state.ts'

type Props={
  entry:WorldEntry
  place:RemoteLocation
  info:string
  agent:boolean
  narrow:boolean
  heading:React.ReactNode
  controls:PlaceControls
}
type Choice = Extract<ShelfRequest,{kind:'remote-choice'}>['action']

/** A remote row can only address the list issued by its own host. */
export function RemoteRow({entry:e,place,info,agent,narrow,controls,heading}:Props){
  const {t,room,shelf}=e
  const here=shelf.visiting?.key===place.key
  const page=here && shelf.folder?.key===place.key?shelf.folder:undefined
  const [showFiles,setFiles]=useState(false)
  const [hideChats,setHidden]=useState(false)
  const title=[place.title,place.server,place.directory].filter(Boolean).join(' · ')
  const state=page ? !page.offline && importantThread(page.conversations)?.state : place.state
  const label=state ? title+' · '+progress[state] : title
  const folded=agent?!showFiles&&hideChats:!showFiles
  const fileRows=here && !narrow && showFiles
  useEffect(()=>{
    if(!here||!page?.token)return
    room?.shelfAction({kind:'remote-files',key:place.key,visible:fileRows})
  },[here,place.key,room,fileRows,page?.token])
  function choose(action:Choice,id?:string){
    if(page)room?.shelfAction({kind:'remote-choice',key:place.key,token:page.token,action,...(id&&{id})})
  }
  useEffect(()=>{
    setFiles(false)
    setHidden(false)
  },[here,agent])
  useEffect(()=>{
    if(!here)return
    const toggle=()=>{e.expand();setFiles(prev=>narrow||!prev)}
    window.addEventListener('noven:remote-files',toggle)
    return ()=>window.removeEventListener('noven:remote-files',toggle)
  },[here,e,narrow])
  function toggle(){
    if(showFiles||!agent)setFiles(prev=>!prev)
    else setHidden(prev=>!prev)
  }
  return <section data-project={place.key} data-here={here} data-remote-project="" aria-label={title}>
    {heading}
    <ShelfRow {...controls} id={place.key} name={place.title} info={info} detailIcon="computer" hint={label}
      active={here} state={state||undefined} offline={!!page?.offline}
      opened={!folded&&here} toggle={here&&(!agent||!!page?.conversations.length||showFiles)?toggle:undefined}
      select={()=>{
        if(!here)return controls.select()
        if(narrow)e.expand()
        choose('home')
      }}
      create={!agent?undefined:{action:'newConversation',disabled:here&&(!page||page.busy||page.offline),run:()=>{
        if(here)choose('new')
        else room?.shelfAction({kind:'remote-place',key:place.key,fresh:true})
      }}}/>
    {fileRows && page && <div data-remote-tree="">
      <div className="nv-remote-path">
        {page.folder && <ActionButton action="back" hit={24} label={t('create.up')} onClick={()=>choose('up')}/>}
        <Button variant="plain" title={title} onClick={()=>choose('home')}>{page.folder || place.title}</Button>
        <ActionButton action="retry" hit={24} onClick={()=>choose('reload')}/>
      </div>
      {page.offline ? <small>{t('create.offline')}</small> :
        page.failed ? <small>{t('create.noList')}</small> :
        page.loading ? <small>{t('canvas.files.loading')}</small> :
        !page.items.length ? <small>{t('create.remoteEmpty')}</small> :
        page.items.map(row=>{
          const path=page.folder?page.folder+'/'+row.name:row.name
          return <Button className="nv-work-thread" variant="plain" data-remote-row="" key={row.name}
            title={row.link?t('create.link'):path} disabled={row.link} aria-current={page.focused===path?'page':undefined}
            onClick={()=>choose('item',row.name)}>
            {glyph(row.folder?'folio':'file',16)}<span>{row.name}</span>
          </Button>
        })}
      {page.more&&<ActionButton action="more" caption={t('create.next')} hit={28} onClick={()=>choose('next')}/>}
    </div>}
    {here && !narrow && agent && !hideChats && !!page?.conversations.length && <ThreadGroup current={page.conversations.findIndex(row=>row.current)}>
      {page.conversations.map(row=>
      <div className="nv-thread-line" key={row.id}>
      <Button className="nv-work-thread" variant="plain" data-remote-chat=""
        aria-current={row.current?'page':undefined} data-state={page.offline?undefined:row.state} title={[row.title||words.startThread,!page.offline && progress[row.state]].filter(Boolean).join(' · ')} disabled={page.busy||page.offline}
        onClick={()=>choose('chat',row.id)}><span>{row.title||words.startThread}</span>
          {!page.offline && rank(row)<2 && <small>{(row.state!=='working'||!row.current) && progress[row.state]}</small>}
        </Button></div>)}
    </ThreadGroup>}
  </section>
}
