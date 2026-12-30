import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactElement } from 'react'
import { ThreadActions } from './ChatFrame.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { Icon } from '../ui/primitives.tsx'
import { MarkdownText } from '../ui/markdown.ts'
import { words as t } from './words.ts'

type Pin = { id:string; text:string }
export const Compare = createContext<{id?:string | undefined; set(value?:Pin):void}>({set:()=>{}})

/** Only a view of a complete reply. Never inject this into a draft, the model's
 * context or a file. The source must still match after a host refresh. */
export function useComparison(rows:ReactElement[]){
  const [pin,set] = useState<Pin>()
  const attached = pin && rows.some(node => node.key === pin.id && node.props.text === pin.text && node.props.compareKey === pin.id)
  const control = useMemo(()=>({id:pin?.id,set}),[pin])
  useLayoutEffect(()=>{ if (pin && !attached) set(undefined) },[attached,pin])
  return { pin:attached ? pin : undefined, control }
}

export function Comparison({text,close}:{text:string;close():void}) {
  const {quote} = useContext(ThreadActions)
  return <aside className="nv-compare" aria-label={t.comparing}>
    <header>
      <Icon name="pin"/>
      {quote && <Quote text={text} label={t.quoteAnswer} quote={quote}/>}
      <ActionButton action="close" label={t.stopCompare} onClick={close}/>
    </header>
    <div className="nv-reply-body" tabIndex={0} dir="auto"><MarkdownText text={text}/></div>
  </aside>
}

export function Quote({text,label,quote}:{text:string;label:string;quote(text:string):void}){
  return <ActionButton action="quoteAnswer" title={label} aria-label={label}
    onMouseDown={event=>event.preventDefault()}
    onClick={event=>{
      const selection=document.getSelection()
      const body=event.currentTarget.closest('article,.nv-compare')?.querySelector('.nv-reply-body')
      const selected=selection && body?.contains(selection.anchorNode) && body.contains(selection.focusNode)
        ? selection.toString().trim() : ''
      quote(selected || text)
    }}/>
}
