import { useCallback, useEffect, useState, type RefObject } from 'react'
import { issueText as copy } from '../assistant/words.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { IssueNote } from '../ui/IssueNote.tsx'
import { nativeButton } from '../ui/native-action.ts'
import { physicalDesk } from './physical-desk.ts'
import { projectArt } from './spatial-media.ts'

type Failure = {
  button: HTMLButtonElement
  image: HTMLImageElement
  src: string
  id: string
  title: string
  stillBroken: () => boolean
}

type Reason = { message:string; code?: string }

async function diagnose(src:string, signal:AbortSignal):Promise<Reason> {
  // Only inspect a local project image, and only after the author asks.
  if (!/^api\/noven-(?:spatial\/media|assets)\?/u.test(src)) return {message:copy.coverHint}
  try {
    const response = await fetch(src,{signal, mode:'same-origin',redirect:'error',cache:'no-store'})
    const code=String(response.status)
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status===404) return {message:src.startsWith('api/noven-assets')?copy.coverBuiltIn:copy.coverAbsent,code}
      return {message:response.status===403 || response.status===401 ? copy.coverAccess:copy.coverRead,code}
    }
    // A successful read alone does not prove the file is a usable picture. Decode off the canvas.
    const data = await response.blob()
    if(signal.aborted)return {message:copy.coverHint}
    const url = URL.createObjectURL(data)
    const test=new Image()
    try {
      test.src=url
      await test.decode()
      return {message:copy.coverBack}
    } catch {
      return {message:copy.coverInvalid}
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    return {message:copy.coverRead}
  }
}

/** Listen only for the sticker's own cover. A missing image inside an article,
 * a web page or a proposed sheet is not a missing project cover. */
export function CoverProblem({frame, root, ready}:{
  frame:RefObject<HTMLIFrameElement>; root:string; ready:boolean
}) {
  const [issue,open]=useState<Failure>()
  const [reason,set]=useState<Reason>({message:copy.coverHint})
  const close = useCallback(()=>open(undefined),[])
  useEffect(()=>{
    const doc=ready && frame.current?.contentDocument
    if (!doc) return
    const failures = new Map<HTMLElement,Failure>()
    const abort = new AbortController()
    function clear(bad:Failure) {
      failures.delete(bad.button)
      bad.button.remove()
      delete bad.image.dataset.coverError
      open(old=>old===bad ? undefined : old)
    }
    function test(image:HTMLImageElement) {
      if (!doc || !image.isConnected || image.tagName!=='IMG') return
      const card = image.closest<HTMLElement>('article.sticker')
      const id = card?.dataset.id
      const src = image.getAttribute('src')
      if(!card || !id || !src || !card.querySelector(':scope > .st-body')?.contains(image)) return
      const grip=physicalDesk.get(doc)
      const tile=grip?.tiles().find(t=>t.id===id)
      if (!grip || !tile || tile.unavailable || tile.illustration || projectArt(tile.coverUrl,root)!==src) return
      const stillBroken = () => {
        const actual = grip.tiles().find(entry=>entry.id===id)
        return !!actual && actual.fileId===tile.fileId && !actual.unavailable && !actual.illustration &&
          grip.describe().root===root && grip.element(id)===card && projectArt(actual.coverUrl,root)===src &&
          image.isConnected && image.getAttribute('src')===src && image.complete && !image.naturalWidth
      }
      if (!stillBroken() || image.dataset.coverError!==undefined) return
      const button=nativeButton(doc,'cause',copy.coverIssue+' · '+copy.cause)
      button.classList.add('nv-cover-cause')
      image.dataset.coverError=''
      const bad = {button,image,id,src,stillBroken,title:tile.displayTitle || tile.title}
      failures.set(button,bad)
      button.onpointerdown=e=>e.stopPropagation()
      button.ondblclick=e=>e.stopPropagation()
      button.onclick=e=>{
        e.stopPropagation()
        if(!stillBroken()) {clear(bad);return}
        set({message:copy.coverHint})
        open(active=>active===bad?undefined:bad)
      }
      card.append(button)
    }
    const sweep=()=>{for(const bad of failures.values()) if(!bad.stillBroken())clear(bad)}
    const options = {capture:true,signal:abort.signal}
    doc.addEventListener('error',event=>test(event.target as HTMLImageElement),options)
    doc.addEventListener('load',sweep,options)
    doc.addEventListener('noven-board-changed',sweep,options)
    doc.querySelectorAll<HTMLImageElement>('article.sticker > .st-body img').forEach(test)
    return () => {
      abort.abort()
      for(const bad of failures.values())clear(bad)
    }
  },[frame,root,ready])
  useEffect(()=>{
    if(!issue) return
    const abort = new AbortController()
    void diagnose(issue.src,abort.signal).then(result=>{
      if(!abort.signal.aborted && issue.stillBroken())set(result)
    })
    return ()=>abort.abort()
  },[issue])
  if (!issue) return null
  const choose=()=>{
    close()
    if (issue.stillBroken())physicalDesk.get(issue.image.ownerDocument)?.pickCover(issue.id)
  }
  const retry=()=>{
    close()
    if (issue.stillBroken()) issue.image.src=issue.src
  }
  return <IssueNote button={issue.button} title={issue.title} message={reason.message} code={reason.code} close={close}>
    <ActionButton action="retry" label={copy.retryCover} onClick={retry}/>
    <ActionButton action="cover" label={copy.chooseCover} onClick={choose}/>
  </IssueNote>
}
