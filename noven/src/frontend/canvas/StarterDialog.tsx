import { useId, useState } from 'react'
import { type ShellT, fmt } from '../locales.ts'
import { DeskFold } from './DeskFold.tsx'
import { Button, Input, SegmentedControl, glyph } from '../ui/primitives.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { command } from '../ui/action-locales.ts'
import type { Creation } from './desk-creation.ts'
import type { SpatialUiCopy } from './spatial-bridge.ts'
import { starterImage } from './starter-image.ts'
import './starter.css'

type Preset=SpatialUiCopy['officialThemes'][number]
type Mode='empty'|'blank'|'sample'

export interface Starter {
  root:string
  parentId?:string
  capId:string
  id:string
  col?:number
  row?:number
}

interface Props {
  target:Starter
  themes:readonly Preset[]
  t:ShellT
  close:()=>void
  next:(kind:'doc'|'folder'|'theme'|'import',initial?:string)=>void
  create:(action:Creation)=>Promise<string|undefined>
}

/** [设计意图] 手牌仍在原来的支点上运动，点下后只有主窗口拥有输入、
 * 确认与撤销焦点。选择入口和直接点牌共用同一份目录与表单；
 * 错误留在刚才的名称旁，切换模板内容不能覆盖自己改过的名字。 */
export function StarterDialog(props:Props){
  const {target,themes,t,next,close}=props
  const [selected,choose]=useState(target.id)
  const labels={close,origin:target.id==='files'?'[data-hs-act=files]':'.sw-board-empty button,#empty-add.show'}
  if(target.id==='files')return <DeskFold {...labels} title={t('spatial.hall.files')}>
    <div className="nv-starter-files">
      <ActionButton data-modal-autofocus action="note" caption={command('note').label} onClick={()=>next('doc')}/>
      <ActionButton action="folder" caption={command('folder').label} onClick={()=>next('folder')}/>
      <ActionButton action="import" label={t('spatial.hall.importCard')} caption={t('spatial.hall.importCard')} onClick={()=>next('import')}/>
    </div>
  </DeskFold>
  const preset=themes.find(item=>item.id===selected)
  if(preset)return <PresetForm {...props} preset={preset}/>
  return <DeskFold {...labels} title={command('theme').label} className="nv-starter-choices">
    <div className="nv-starter-grid">
      {themes.map((item,i)=><Button key={item.id} variant="plain" onClick={()=>choose(item.id)}
        data-modal-autofocus={i===0||undefined}>
        <img src={starterImage(item.artwork)} alt=""/><span>{item.title}</span>
      </Button>)}
      <Button variant="plain" onClick={()=>next('theme')}>{glyph('plus',26)}<span>{t('spatial.hall.noTemplate')}</span></Button>
    </div>
  </DeskFold>
}

function PresetForm({preset,t,next,create,target,close}:Props&{preset:Preset}){
  const initial=preset.def||preset.title
  const [name,rename]=useState<string>()
  const [mode,choose]=useState<Mode>(preset.blank?'empty':'blank')
  const [variant,setVariant]=useState<'map'|'cards'>('map')
  const [error,report]=useState<string>()
  const [busy,pending]=useState(false)
  const form=useId()
  const title=name??(mode==='sample'?preset.example:initial)
  const options:{value:Mode;label:string}[]=[
    {value:'blank',label:t('spatial.hall.blankLayout')},
    {value:'sample',label:t('spatial.hall.sampleLayout')}
  ]
  if(preset.blank) options.unshift({value:'empty',label:t('spatial.hall.emptyBadge')})
  async function submit(){
    if(!title.trim()||busy)return
    pending(true)
    report(undefined)
    const failure=await create({kind:'createRealSticker',title:title.trim(),createKind:'theme',
      ...(target.col!==undefined&&target.row!==undefined&&{col:target.col,row:target.row}),capId:target.capId,...(target.parentId && {parentId:target.parentId}),presetId:preset.id,templateMode:mode,alternate:variant==='cards'&&mode!=='empty'})
    if(!failure)return close()
    report(failure)
    pending(false)
  }
  return <DeskFold className="nv-starter-dialog" origin={'[data-hs-preset="'+CSS.escape(preset.id)+'"]'} title={fmt(t,'spatial.hall.createPresetTitle',{preset:preset.title})}
    busy={busy} close={close} footer={<>
      {preset.id==='free'&&<Button variant="ghost" disabled={busy} data-plain onClick={()=>next('theme',title.trim())}>
        {t('spatial.hall.noTemplate')}</Button>}
      <Button disabled={busy} onClick={close}>{t('ui.cancel')}</Button>
      <Button type="submit" variant="accent" id="pr-confirm" form={form} disabled={!title.trim()||busy}>
        {t('spatial.hall.createPresetConfirm')}</Button>
    </>}>
    <form id={form} onSubmit={event=>{event.preventDefault();void submit()}}>
      <div className="nv-starter-title">
        <img src={starterImage(preset.artwork)} alt=""/>
        <Input autoFocus id="pr-name" aria-label={t('spatial.folder.promoteName')}
          value={title} maxLength={80} autoComplete="off" disabled={busy} placeholder={initial}
          onFocus={event=>{if(name===undefined)event.target.select()}}
          onChange={event=>{rename(event.target.value);report(undefined)}}/>
      </div>
      <SegmentedControl choice id="pr-mode" label={t('spatial.hall.content')} value={mode} options={options}
        onChange={choose} disabled={busy}/>
      {preset.alternate&&mode!=='empty'&&<SegmentedControl<'map'|'cards'> choice id="pr-variant"
        label={t('spatial.hall.variant')} value={variant} disabled={busy}
        options={[{value:'map',label:t('spatial.hall.mapLayout')},{value:'cards',label:t('spatial.hall.cardsLayout')}]}
        onChange={setVariant}/>}
      <div className="nv-starter-folders">{glyph('folder')}
      <ul aria-label={t('spatial.hall.createPresetSpokes')}>
        {preset.spokes.map(label=><li key={label}>{label}</li>)}
      </ul></div>
      {error&&<div role="alert">{error}</div>}
    </form>
  </DeskFold>
}
