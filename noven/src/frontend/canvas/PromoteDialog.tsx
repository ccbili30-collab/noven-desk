import {useId,useRef,useState} from 'react'
import {pickedImage} from '../read-file.ts'
import {resolveHeroMoment,skyArt} from '../art.ts'
import {type ShellT} from '../locales.ts'
import {folderOp,workspaceIssue} from '../workspace-api.ts'
import {ActionButton} from '../ui/Actions.tsx'
import {Button,glyph,Input,Modal,Tooltip} from '../ui/primitives.tsx'
import {command} from '../ui/action-locales.ts'
import {storeProjectImage} from './spatial-media.ts'

export type Promotion={root:string;path:string;fileId:string;title:string}
type Field='sky'|'avatar'
type Picture={preview:string;url?:string}
type Pictures=Record<Field,Picture|undefined>

/** [设计意图] 天幕与头像各自读取，换图或取消后，旧结果不能接管新选择。
 * 只有用户确认才保存图片，两次上传与文件夹核验都成功后才进入主题。
 * 失败留在原表单，重试复用已经存好的图片，不改真实目录名。
 */
export function PromoteDialog({target,t,close,here,enter}:{
  target:Promotion;t:ShellT;close():void;here():boolean;enter():void
}){
  const form=useId()
  const [name,title]=useState(target.title)
  const [busy,lock]=useState(false)
  const [issue,report]=useState('')
  const [pics,replace]=useState<Pictures>({sky:undefined,avatar:undefined})
  const sequence=useRef({sky:0,avatar:0})
  const [reading,read]=useState({sky:false,avatar:false})
  const [invalid,fail]=useState({sky:false,avatar:false})
  const sky=useRef<HTMLInputElement>(null)
  const avatar=useRef<HTMLInputElement>(null)
  const failed=invalid.sky||invalid.avatar
  const valid=!!name.trim()&&!busy&&!reading.sky&&!reading.avatar&&!failed
  async function pick(field:Field,file?:File){
    const seq=++sequence.current[field]
    report('')
    fail(last=>({...last,[field]:false}))
    read(last=>({...last,[field]:!!file}))
    if(!file){replace(last=>({...last,[field]:undefined}));return}
    try{
      const preview=await pickedImage(file,field==='sky'?1400:320,0.8)
      if(seq===sequence.current[field])replace(last=>({...last,[field]:{preview}}))
    }catch{
      if(seq===sequence.current[field])fail(last=>({...last,[field]:true}))
    }finally{
      if(seq===sequence.current[field])read(last=>({...last,[field]:false}))
    }
  }
  async function publish(){
    if(!valid||busy)return
    const {root,path,fileId}=target
    lock(true)
    report('')
    try{
      const urls:Partial<Record<Field,string>>={}
      for(const key of ['sky','avatar'] as const){
        if(!here())return report(t('spatial.tree.reselect'))
        const pic=pics[key]
        if(!pic)continue
        const url=pic.url??await storeProjectImage(root,pic.preview)
        if(!url)return report(t('spatial.media.failed'))
        urls[key]=url
        if(!pic.url)replace(last=>({...last,[key]:{...pic,url}}))
      }
      if(!here())return report(t('spatial.tree.reselect'))
      await folderOp({root},{op:'promote_theme',path,fileId,title:name.trim(),...urls})
      if(here())enter()
      close()
    }catch(error){report(workspaceIssue(t,error))}
    finally{lock(false)}
  }
  function picture(field:Field){
    const wide=field==='sky'
    const file=wide?sky:avatar
    const label=t(wide?'spatial.folder.promoteSky':'spatial.folder.promoteAvatar')
    const selected=pics[field]
    return <div className={'nv-art-field nv-art-'+field}>
      <input type="file" hidden ref={file} disabled={busy} data-image={field} accept="image/*"
        onChange={e=>{
          const chosen=e.currentTarget.files?.[0]
          e.currentTarget.value=''
          if(chosen)void pick(field,chosen)
        }}/>
      <Tooltip label={label} portal side="top">
        <Button variant="plain" aria-label={label} aria-busy={reading[field]} disabled={busy} className="nv-art-pick"
          onClick={()=>file.current?.click()}>
          {selected?<img src={selected.preview} alt=""/>:wide?<span className="nv-default-sky" style={{maskImage:`url("${skyArt(resolveHeroMoment(new Date().getHours()))}")`}}/>:glyph('person',24)}
          <span className="nv-art-pen">{glyph(invalid[field]?'alert':reading[field]?'clock':wide?'pic':'edit')}</span>
        </Button>
      </Tooltip>
      {(selected||invalid[field])&&<ActionButton action="clear" label={command('clear').label+label}
        hit={24} disabled={busy} onClick={()=>void pick(field)}/>}
    </div>
  }
  return <Modal open className="nv-create-entry nv-promote" title={t('spatial.folder.promoteTheme')} busy={busy}
    closeLabel={command('close').label} onClose={close} footer={<>
      <Button onClick={close} disabled={busy}>{t('ui.cancel')}</Button>
      <Button type="submit" form={form} variant="accent" disabled={!valid}>{t('spatial.folder.promoteTheme')}</Button>
    </>}>
    <form id={form} onSubmit={event=>{event.preventDefault();void publish()}}>
      <div className="nv-room-art">{picture('sky')}{picture('avatar')}</div>
      <Input data-modal-autofocus aria-label={t('spatial.folder.promoteName')} placeholder={t('spatial.folder.promoteName')}
        disabled={busy} value={name} onChange={e=>title(e.target.value)} onFocus={e=>e.currentTarget.select()}/>
      {(issue||failed)&&<div role="alert">{issue||t('spatial.media.failed')}</div>}
    </form>
  </Modal>
}
