import { CardBar, CardDesign, CardHost } from './CardHost.ts'
import { createPortal } from 'react-dom'
import { Button, glyph } from '../ui/primitives.tsx'
import { CodeArea } from '../ui/CodeArea.tsx'
import type { ReactNode } from 'react'
import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ShellT } from '../locales.ts'
import { connectCard, type CardControls } from './card-controls.ts'

interface Props {
  status: ReactNode
  text: string
  t: ShellT
  stage: (text: string) => void
  composing: (value: boolean) => void
  save: () => void
}

// Render only inert card markup. Never run the file's script or let the file request a write.
function preview(text: string) {
  const template = document.createElement('template')
  // Locate the active body in the browser's parse, not by matching the first and
  // last tag in the file. Comments, a footer or a hidden draft may contain either.
  const marker = crypto.randomUUID()
  template.innerHTML = text.replace(/<main>|<\/main>/giu, (tag: string, offset: number) =>
    tag[1] === '/' ? marker + offset + marker + tag : tag + marker + (offset + tag.length) + marker)
  const main = template.content.querySelector('main:not([hidden])')
  const start = Number(main?.firstChild?.nodeValue?.match(new RegExp('^' + marker + '(\\d+)' + marker))?.[1])
  const end = Number(main?.lastChild?.nodeValue?.match(new RegExp(marker + '(\\d+)' + marker + '$'))?.[1])
  if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return
  template.innerHTML = text
  // Keep filtered source out of the live document. Restore it only in the serialized
  // copy, so an edit elsewhere cannot silently erase a link, caption or embedded file.
  const removed = new Map<string, string>()
  const prefix = 'data-nv-' + crypto.randomUUID() + '-'
  function remember(value: string) {
    const marker = prefix + removed.size
    removed.set(marker, value)
    return marker
  }
  for (const el of template.content.querySelectorAll('script,link,base,meta,iframe,frame,object,embed,form,template,foreignObject')) {
    if (!el.closest('main')) el.remove()
    else el.replaceWith(document.createComment(remember(el.outerHTML)))
  }
  for (const el of template.content.querySelectorAll('*')) {
    for (const { name, value } of [...el.attributes]) {
      if (!/^(on|href|xlink|srcdoc|autofocus)/i.test(name)) continue
      if (el.closest('main')) el.setAttribute(remember(name + '="' + value.replaceAll('&', '&amp;').replaceAll('"', '&quot;') + '"'), '')
      el.removeAttribute(name)
    }
  }
  function restore(value: string) {
    for (const [token, original] of removed) {
      value = value.replaceAll('<!--' + token + '-->', () => original).replaceAll(token + '=""', () => original)
    }
    return text.slice(0, start) + value + text.slice(end)
  }
  const html = `<!doctype html><html data-author><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'">
  ${template.innerHTML}
  <style>
    html{font-size:clamp(1.25px,min(calc((100vw - 46px) / var(--design)),calc((100vh - 42px) / var(--card-height,175))),1.86px)}
    body{padding:clamp(14px,3.2vw,24px);overflow:auto}
    main{padding:0;max-width:min(1110px,calc(var(--design)*2.7px));height:max(100%,calc(var(--card-height,178)*1.3px));max-height:880px;margin:auto}
    [contenteditable]{cursor:text;white-space:pre-wrap;overflow-wrap:anywhere;caret-color:var(--mint-d);outline:none!important;border-radius:3px}
    [contenteditable]:empty:before{content:attr(data-placeholder);color:var(--t3);pointer-events:none}
    [contenteditable]:hover{background-color:var(--mint-s)}
    [contenteditable]:focus{background-color:color-mix(in srgb,var(--mint-s) 52%,transparent);box-shadow:0 1px var(--mint-d)}
    [data-selected]:not([contenteditable]){box-shadow:inset 2px 0 var(--mint)}
    [data-map-mode], [data-map-mode] *{cursor:crosshair!important}
    [data-move]{touch-action:none;cursor:grab}
    [data-move]:hover:before,[data-move][data-selected]:before{content:'✥';position:absolute;right:100%;top:0;padding:3px;cursor:move;font-size:16px;line-height:18px;color:var(--mint-d);touch-action:none}
    [data-pin]{z-index:2}
    [data-pin]>span{white-space:nowrap}
    .pic.pic img{object-fit:contain}
    .pic.round img,[data-canvas]>.pic img,[data-layer]>.pic img{object-fit:cover}
    .pic:empty::after{content:'＋';color:var(--t3);font-size:16rem}
    .item>div:last-child{overflow:auto;max-height:60%}
    [data-list]:not([data-list=graph]):not([data-list=pins]){overflow:auto}
    .grid>.soft:has(>.box){overflow:auto}
    input[type=color]{max-height:100%;align-self:center}
    svg:has(polyline) circle{cursor:ns-resize;touch-action:none;r:4.5px}
    .grid:has(>input[type=color]) input[type=color]{height:auto;aspect-ratio:1}
    [data-layer] .abs>.badge{height:auto}
    .track{overflow:auto;gap:8px}
    .stop,.check,.stack>[contenteditable]{flex-shrink:0}
    audio:not([hidden]){min-height:38px}
    @media(max-width:560px){main{min-width:min(100%,calc(var(--design)*1.3px))}body{padding:14px}}
  </style>`
  return { html, restore }
}

export function CardAuthor(props: Props) {
  const host = useContext(CardHost)
  const bar = useContext(CardBar)
  const latest = useRef(props)
  latest.current = props
  const [source, setSource] = useState(() => preview(props.text))
  const original = useRef(props.text)
  const [tools, setTools] = useState<CardControls>()
  const frame = useRef<HTMLIFrameElement>(null)
  const [error, setError] = useState(false)
  const media = useRef<HTMLInputElement>(null)
  const t = props.t
  useLayoutEffect(() => {
    if (props.text === original.current) return
    original.current = props.text
    setSource(preview(props.text))
  }, [props.text])
  useLayoutEffect(() => {
    const panel = frame.current?.closest<HTMLElement>('.nv-sp-focus-panel')
    if (!panel) return
    const width = Number(original.current.match(/--design:(\d+)/)?.[1] ?? 360)
    const height = Number(original.current.match(/--card-height:(\d+)/)?.[1] ?? (width > 600 ? 155 : 178))
    const scale = Math.min(1.92, 972 / width)
    panel.style.setProperty('--card-width', Math.min(1020, Math.max(524, width * 1.95 + 52)) + 'px')
    panel.style.setProperty('--card-height', Math.min(820, Math.max(width > 600 ? 292 : 338, Math.round(height * scale) + 108)) + 'px')
    return () => { panel.style.removeProperty('--card-width'); panel.style.removeProperty('--card-height') }
  }, [])
  const design = useContext(CardDesign)
  function applyDesign(doc?: Document | null) {
    if (!doc?.head) return
    let style = doc.head.querySelector('style[data-shared-design]')
    if (!design) return style?.remove()
    if (!style) {
      style = doc.createElement('style')
      style.setAttribute('data-shared-design', '')
      doc.head.append(style)
    }
    style.textContent = design
  }
  useLayoutEffect(() => { applyDesign(frame.current?.contentDocument) }, [design])
  const bind = () => {
    const doc = frame.current?.contentDocument
    if (!source || !doc?.querySelector('main:not([hidden])')) return
    applyDesign(doc)
    connectCard(doc, t, {
      track: promise => {
        if (!host) return
        host.importing.add(promise)
        void promise.finally(() => host.importing.delete(promise))
      },
      tools: setTools, error: setError,
      pick: (audio, handle) => {
        const input = media.current!
        input.value = ''
        input.accept = audio ? 'audio/*' : 'image/*'
        input.onchange = () => { if (input.files?.[0]) handle(input.files[0]) }
        input.click()
      },
      save: () => latest.current.save(),
      composing: active => latest.current.composing(active),
      changed: value => {
        if (doc !== frame.current?.contentDocument) return
        original.current = source.restore(value)
        latest.current.stage(original.current)
      },
    })
  }
  const floating = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const target = tools?.target
    const box = floating.current
    if (!target || !box) return
    const win = target.ownerDocument.defaultView!
    const place = () => {
      const r = target.getBoundingClientRect()
      box.hidden = r.top > win.innerHeight || r.bottom < 0
      const top = r.top > box.offsetHeight + 6 ? r.top - box.offsetHeight - 5 : r.bottom + 5
      box.style.top = Math.max(5, Math.min(top, win.innerHeight - box.offsetHeight - 5)) + 'px'
      box.style.left = Math.max(5, Math.min(r.right, win.innerWidth - 5) - box.offsetWidth) + 'px'
    }
    place()
    win.addEventListener('scroll', place, true)
    win.addEventListener('resize', place)
    return () => {
      win.removeEventListener('scroll', place, true)
      win.removeEventListener('resize', place)
    }
  }, [tools])
  if (!source) return <>
    {bar ? createPortal(props.status, bar) : props.status}
    <CodeArea label={t('card.edit')} text={props.text} onDraft={props.stage} lineNumbers={false} />
  </>
  const actions = <>
    {props.status}
    {tools?.undo && <Button variant="plain" type="button" title={t('card.undo')} aria-label={t('card.undo')} onClick={tools.undo}>{glyph('undo', 15)}</Button>}
    {tools?.add && <Button variant="plain" type="button" onClick={tools.add} title={t(tools.label)}>{glyph('plus', 14)}{t(tools.label)}</Button>}
    {tools?.pin && <Button variant="plain" type="button" aria-pressed={tools.placing} onClick={tools.pin}>{glyph('pin', 14)}{t('card.pin')}</Button>}
  </>
  const image = tools?.image
  return <div className="nv-card-author">
    {bar ? createPortal(actions, bar) : <div className="nv-card-bar">{actions}</div>}
    {tools?.placing && <small className="nv-card-feedback">{t('card.drag')}</small>}
    {error && <span role="alert" className="nv-card-feedback">{t('card.error')}</span>}
    {tools?.target && <div className="nv-card-tools" ref={floating}>
      {tools.task && <Button variant="plain" type="button" onClick={tools.task}>{t('card.task')}</Button>}
      {tools.visit && <Button variant="plain" type="button" onClick={tools.visit}>{t('card.visit')}</Button>}
      {tools.color && <label>{t('card.pick')} <input type="color" value={tools.color.value} onChange={e => tools.color?.set(e.target.value)} /></label>}
      {tools.move && <>
        <Button variant="plain" type="button" aria-label={t('card.before')} title={t('card.before')} onClick={() => tools.move?.(-1)}><span className="nv-card-back">{glyph('down', 14)}</span></Button>
        <Button variant="plain" type="button" aria-label={t('card.after')} title={t('card.after')} onClick={() => tools.move?.(1)}>{glyph('down', 14)}</Button>
      </>}
      {tools.remove && <Button variant="plain" type="button" className="nv-card-remove" title={t('card.remove')} aria-label={t('card.remove')} onClick={tools.remove}>{glyph('trash', 14)}</Button>}
      {image && <>
        <Button variant="plain" type="button" onClick={image.replace}>{glyph('pic', 14)}{t('card.change')}</Button>
        <Button variant="plain" type="button" onClick={image.fit}>{t('card.fit')}</Button>
        <Button variant="plain" type="button" title={t('card.clear')} aria-label={t('card.clear')} className="nv-card-remove" onClick={image.clear}>{glyph('trash', 14)}</Button>
        <div className="nv-card-crop">
          {(['zoom','x','y'] as const).map(key => <label key={key}>{t(`card.${key}`)}
            <input type="range" min={key === 'zoom' ? 100 : 0} max={key === 'zoom' ? 300 : 100}
              value={image[key]} onChange={e => image.crop(key, Number(e.target.value))} /></label>)}
        </div>
      </>}
    </div>}
    <input ref={media} type="file" hidden />
    <iframe ref={frame} title={t('card.edit')} sandbox="allow-same-origin" srcDoc={source.html} onLoad={bind} />
  </div>
}
