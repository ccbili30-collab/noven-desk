/**
 * [设计意图] 跨过画布边缘时仍由原来的物理系统接手。让上层对话暂时透过真实的这一次按压，
 * 工作室占满底面，画布只用左边。禁止模拟移动、重新拖拽或在未松手时投递。
 */
export function sharePointer(report: (held:boolean)=>void, focusCanvas: (x?:number,y?:number)=>void, takeCanvas:()=>void, editorFocus:(editing:boolean)=>void) {
  const active = new AbortController()
  let release = () => {}
  const linked = new WeakSet<Document>()
  function watch(doc:Document) {
    if (linked.has(doc)) return
    linked.add(doc)
    // A pointer press may be the start of a drop into the composer. Decide on release.
    const options = {capture:true,signal:active.signal}
    // The host sees only the outer frame. Never send field values or individual keystrokes.
    doc.addEventListener('focusin',()=>{
      const field=doc.activeElement as HTMLElement | null
      editorFocus(!!field && (field.isContentEditable || field.matches('input,textarea,select,[role=textbox]')))
    },options)
    doc.addEventListener('focusout',()=>editorFocus(false),options)
    // Real input inside a canvas never bubbles to its parent window.
    if(doc!==document) {
      doc.addEventListener('wheel',event=>{
        if(event.isTrusted && (event.deltaX || event.deltaY))takeCanvas()
      },{...options,passive:true})
      doc.addEventListener('pointerdown',event=>{
        if(event.isTrusted && event.isPrimary)takeCanvas()
      },options)
      doc.addEventListener('keydown',event=>{
        if(event.isTrusted && !event.repeat && !['Shift','Control','Alt','Meta','CapsLock'].includes(event.key))takeCanvas()
      },options)
    }
    doc.addEventListener('pointerup',event=>{
      if (!event.isTrusted || !event.isPrimary || event.button!==0) return
      const offset = doc.defaultView?.frameElement?.getBoundingClientRect()
      focusCanvas(event.clientX+(offset?.left??0),event.clientY+(offset?.top??0))
    },options)
    doc.addEventListener('keydown',event=>{
      if (event.isTrusted && !event.isComposing && !event.altKey && !event.metaKey && !event.ctrlKey && event.key!=='Escape') focusCanvas()
    },options)
    doc.addEventListener('pointerdown',event=>{
      if(!event.isPrimary || event.button!==0 || !event.isTrusted) return
      if(doc===document && !(event.target instanceof Element && event.target.closest('.nv-stree-main,.nv-air-plane')))return
      release()
      const gesture=new AbortController()
      const options={signal:gesture.signal,capture:true}
      const finish=()=>{
        gesture.abort()
        report(false)
        release=()=>{}
      }
      release=finish
      for(const target of [doc,document]) {
        target.addEventListener('pointerup',finish,options)
        target.addEventListener('pointercancel',finish,options)
        target.addEventListener('keydown',e=>{if(e.key==='Escape')finish()},options)
      }
      // Moving focus from the tree to its canvas also blurs the parent document.
      window.addEventListener('blur',()=>{ if(!document.hasFocus())finish() },options)
      window.addEventListener('pointermove',e=>{if(!e.buttons)finish()},options)
      report(true)
    },{capture:true,signal:active.signal})
  }
  watch(document)
  function link(iframe:HTMLIFrameElement) {
    const doc=iframe.contentDocument
    if(doc && iframe.matches('.nv-sp-frame') && doc.location.origin===location.origin)watch(doc)
  }
  document.querySelectorAll<HTMLIFrameElement>('iframe.nv-sp-frame').forEach(link)
  document.addEventListener('load',e=>{
    if(e.target instanceof HTMLIFrameElement)link(e.target)
  },{capture:true,signal:active.signal})
  return ()=>{release();active.abort()}
}
