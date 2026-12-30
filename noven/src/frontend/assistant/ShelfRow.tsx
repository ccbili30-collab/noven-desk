import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { StudioThread } from '../../protocol/studio-threads.d.ts'
import { useEntryKeys } from '../ui/use-entry-keys.ts'
import { asset } from '../art.ts'
import { Button, glyph, Input, Menu, type IconName, type MenuEntry } from '../ui/primitives.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { command } from '../ui/action-locales.ts'
import { persist } from './memory.ts'
import { covers } from './shelf-covers.ts'
import { notifyUndo } from '../ui/interact.tsx'
import { progress, rank } from './thread-state.ts'
import { words } from './words.ts'
import type { useShelfOrder } from './shelf-order.ts'
import type { nativeRoom } from './native-room.ts'

type Option = {label:string; icon:IconName; run():void; disabled?:boolean}
type Item = Option|false|undefined|null
type ExtraActions = {items():MenuEntry[];select(key:string):void}

/** The right click menu and the visible disclosure share the same commands. */
export function useRowMenu(items:Item[],extra?:ExtraActions,extraFirst=false){
  const [at,open]=useState<{node:HTMLElement;rect?:DOMRect}>()
  const options=items.filter((option):option is Option=>!!option)
  const context=(event:MouseEvent<HTMLElement>)=>{
    event.preventDefault()
    event.stopPropagation()
    open({node:event.currentTarget,rect:new DOMRect(event.clientX,event.clientY,1,1)})
  }
  const baseItems:MenuEntry[]=options.map(({icon,label,disabled},i)=>({icon:glyph(icon,15),label,disabled:!!disabled,id:String(i)}))
  const extraItems=extra?.items()??[]
  const menuItems:MenuEntry[]=extraFirst && extraItems.length
    ? [...extraItems, ...(baseItems.length ? [{ type: 'separator' as const, id: 'extra-top-sep' }, ...baseItems] : [])]
    : [...baseItems, ...extraItems]
  return {
    context,
    toggle:(event:MouseEvent<HTMLButtonElement>)=>open(at?undefined:{node:event.currentTarget}),
    active:!!at,
    menu:at&&<Menu open portal dense autoFocus align="end" anchor={null} anchorElement={at.node}
      getAnchorRect={()=>at.rect??at.node.getBoundingClientRect()} onClose={()=>open(undefined)}
      items={menuItems}
      onSelect={key=>{open(undefined);const option=options[Number(key)];if(option)option.run();else extra?.select(key)}}/>
  }
}

export function ShelfName({title,label,save,exit,suggestion}:{title:string;label:string;suggestion?:string;save(value:string):Promise<void>|void;exit():void}){
  const [value,set]=useState(title)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const field=useRef<HTMLDivElement>(null)
  useEntryKeys(field)
  return <div ref={field} data-entry-zone="" className="nv-shelf-name">
    <Input autoFocus placeholder={suggestion} value={value} aria-label={label} maxLength={120} readOnly={busy} onFocus={e=>e.target.select()}
      onBlur={()=>{if(!busy)exit()}} onChange={e=>{set(e.target.value);fail('')}} onKeyDown={e=>{
        e.stopPropagation()
        if(e.nativeEvent.isComposing || busy)return
        if(e.key==='Escape'){e.preventDefault();exit()}
        if(e.key!=='Enter')return
        e.preventDefault()
        const name=value.trim()||suggestion
        if(!name)return
        if(name===title)return exit()
        wait(true)
        void Promise.resolve().then(()=>save(name)).then(exit).catch(err=>{
          wait(false)
          fail(err instanceof Error && err.message || words.unsuccessful)
        })
      }}/>
    {!!error&&<small role="alert">{error}</small>}
  </div>
}

/** Only confirm a manual change once the current profile holds the new value. */
export function saveShelfChoice(key:string,value:string){
  if(persist(key,value))return true
  notifyUndo({text:words.unchangedShelf})
  return false
}

export type PlaceControls={
  order:ReturnType<typeof useShelfOrder>
  above?:string|undefined
  below?:string|undefined
  narrow:boolean
  select():void
}

type TitleProps=PlaceControls&{
  extra?:ExtraActions
  name:string
  id:string
  info?:string|undefined
  detailIcon?:'computer'|'branch'|undefined
  hint:string
  active:boolean
  disabled?:boolean
  tree?:boolean
  opened?:boolean|undefined
  toggle?:(()=>void)|undefined
  create?:{action:'newConversation'|'newShelfDocument';run:()=>void;disabled?:boolean}|undefined
  state?:StudioThread['state']|'draft'|undefined
  attention?:(()=>void)|undefined
  signalOnly?:boolean
  rename?:(value:string)=>Promise<void>
  offline?:boolean
  searchTree?:boolean
}

/** Selection and disclosure remain separate hit targets in both layouts. */
export function ShelfRow(p:TitleProps){
  const {id,name,info,hint,active,tree,narrow,select,toggle,opened,state,order,above,below}=p
  const [editing,rename]=useState(false)
  const image=order.covers.get(id) ?? 0
  const pinned=order.marked(id)
  const pin=pinned?'unpinWorld':'pinWorld'
  const {context,toggle:more,active:shown,menu}=useRowMenu([
    !!p.create&&{icon:command(p.create.action).icon,label:command(p.create.action).label,run:p.create.run,disabled:!!p.create.disabled},
    !!p.rename&&{icon:'edit',label:words.renameWorld,run:()=>rename(true)},
    {icon:'pin',label:command(pin).label,run:()=>order.pin(id)},
    {icon:'up',label:words.moveUp,disabled:!above,run:()=>above&&order.reorder(id,above,false)},
    {icon:'down',label:words.moveDown,disabled:!below,run:()=>below&&order.reorder(id,below,true)},
    !!order.toggleFavorite&&{icon:'folder',label:order.favorite(id)?words.removeUsual:words.addUsual,run:()=>order.toggleFavorite?.(id)},
    {icon:'pic',label:words.changeCover,run:()=>{
      const next=(image+1)%covers.length
      if(saveShelfChoice('noven.cover.'+id,String(next)))order.refreshCovers()
    }},
    p.searchTree&&{icon:'search',label:command('searchTree').label,run:()=>window.dispatchEvent(new Event('noven:tree-search-toggle'))}
  ],p.extra,!!p.disabled)
  const showState=state && (narrow||!opened||tree||p.offline||p.signalOnly)
  const label=[name,info,state&&progress[state],p.offline&&words.offlineChat].filter(Boolean).join(' · ')
  const light=showState&&<i data-state={state} aria-hidden="true"/>
  const wrapper=tree?' nv-project-row':''
  return <div className={'nv-threads-title'+wrapper} data-active={active} data-options={shown||undefined}
    data-missing={p.disabled||p.offline} {...(!editing&&order.drag(id))} onContextMenu={editing?undefined:context}>
    {editing&&p.rename?<ShelfName label={words.renameWorld} title={name} save={p.rename} exit={()=>rename(false)}/>:<>
      <Button className={'nv-shelf-place'+(tree?' nv-stree-root-main':'')} variant="plain" title={hint} aria-label={label}
        aria-current={active?'page':undefined} onClick={p.disabled?more:narrow&&showState?p.attention??select:select}>
        <img loading="lazy" className="nv-shelf-cover" draggable="false" src={asset(covers[image]!)} alt=""/>
        {!narrow&&<span className="nv-place-text">
          <strong className={tree?'nv-stree-root-lbl':undefined}>{name}</strong>
          {!!info&&<small>{p.detailIcon&&glyph(p.detailIcon,12)}<span>{info}</span></small>}
        </span>}
        {narrow&&light}
        {narrow&&(p.disabled||p.offline)&&glyph('alert',14)}
      </Button>
      {!narrow&&<>

        {showState?<Button variant="plain" className="nv-work-signal" onClick={p.attention??select} title={label}>
          {light}<span>{progress[state]}</span></Button>:pinned&&<span className="nv-shelf-mark">{glyph('pin',13)}</span>}
        {(p.disabled||p.offline)&&<span className="nv-shelf-alert" aria-hidden="true">{glyph('alert',14)}</span>}
        <ActionButton className="nv-slot-menu" action="more" label={name+' · '+words.worldActions} hit={24} aria-expanded={shown} onClick={more}/>
        {p.create&&<ActionButton className="nv-shelf-write" action={p.create.action} hit={24} disabled={!!p.create.disabled} onClick={p.create.run}/>}
        {toggle&&<ActionButton className={tree?'nv-stree-fold':undefined} action={opened?'fold':'expand'}
          hit={24} aria-expanded={opened} onClick={toggle}/>}
      </>}
      {menu}
    </>}
  </div>
}

/** The current marker belongs to the list and travels between row centres. */
export function ThreadGroup({current, children}:{current:number; children:ReactNode}){
  return <div className="nv-thread-rows">
    {children}
    {current>=0&&<i aria-hidden="true" className="nv-thread-dot" style={{top:'calc((0.5 + '+current+') * var(--nv-thread-step))'}}/>}
  </div>
}

/** The title is only a label. All commands address the original session. */
export function ThreadRow({room,row,current}:{room:ReturnType<typeof nativeRoom>;row:StudioThread;current:boolean}){
  const [editing,rename]=useState(false)
  const {title,id,directoryId,state,pinned,archived}=row
  const edit=(action:Parameters<typeof room.editThread>[2])=>room.editThread(directoryId,id,action)
  const {context,toggle,active,menu}=useRowMenu([
    {icon:'edit',label:words.editThread,run:()=>rename(true)},
    {icon:'pin',label:pinned?words.unpinThread:words.pinThread,run:()=>edit(pinned?'unpin':'pin')},
    {icon:'book',label:archived?words.restoreThread:words.archiveThread,run:()=>edit(archived?'restore':'archive')},
    {icon:'x',label:words.closeThread,run:()=>edit('close')}
  ])
  return <div className="nv-thread-line" data-options={active||undefined} onContextMenu={editing?undefined:context}>
    {editing?<ShelfName title={title} label={words.editThread} save={value=>room.editThread(directoryId,id,'rename',value)} exit={()=>rename(false)}/>:<>
      <Button variant="plain" className="nv-work-thread" aria-current={current?'page':undefined} data-state={state}
        title={[title||words.startThread,progress[state]].join(' · ')} onClick={()=>room.openThread(directoryId,id)}>
        <span>{title||words.startThread}</span>
        {rank(row)<2?<small>{progress[state]}</small>:row.draft?<small>{words.draftTag}</small>:archived?<small>{words.savedThread}</small>:pinned&&glyph('pin',12)}
      </Button>
      <ActionButton className="nv-slot-menu" action="more" hit={24} label={title+' · '+words.chatActions} aria-expanded={active} onClick={toggle}/>
      {menu}
    </>}
  </div>
}
