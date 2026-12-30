import { useState, useLayoutEffect, useRef } from 'react'
import type { ShellT } from '../locales.ts'
import { DeskFold } from './DeskFold.tsx'
import { Button, Input, glyph, type IconName } from '../ui/primitives.tsx'
import { command } from '../ui/action-locales.ts'
import { addOrigin, foldSticker, landSticker, steadyDesk, unfoldSticker } from './desk-morph.ts'
import type { Creation, CreatePrompt } from './desk-creation.ts'

type Props = {
  prompt: CreatePrompt
  presets?: () => void
  t: ShellT
  close(): void
  create(action: Creation, identified: (id: string) => void): Promise<string | undefined>
}
const kinds = ['doc', 'folder', 'html', 'url', 'theme'] as const
const icons = { doc:'note', folder:'folder', html:'code', url:'globe', theme:'theme' } as const satisfies Record<string,IconName>

/** The chosen cell stays attached to the same request through the split, name and receipt. */
export function DeskCreateDialog({ prompt, t, close, create, presets }: Props) {
  const { initial='', createKind, capId, parentId, col, row } = prompt
  const [expanded, expand] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const [kind, choose] = useState(createKind ?? 'doc')
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, report] = useState<string>()
  const titles = {
    desk:command('addDesk').label, doc:t('spatial.create.doc'), folder:t('spatial.create.folder'),
    theme:t('spatial.create.theme'), html:t('spatial.mod.html'), url:t('spatial.mod.url'),
  }
  const origin = createKind === 'desk' ? '#spoke [data-action=addDesk]' : addOrigin
  useLayoutEffect(() => {
    const field = input.current?.form
    if (!field) return
    field.closest('.nv-desk-fold')?.dispatchEvent(new Event('noven-fold-place'))
    return unfoldSticker(field, origin)
  }, [origin])
  useLayoutEffect(() => {
    if (busy) return
    if (!expanded) input.current?.focus({preventScroll:true})
    else options.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({preventScroll:true})
  }, [kind,expanded,busy])
  function select(value: keyof typeof icons) {
    choose(value)
    report(undefined)
    expand(false)
  }
  function dismiss() {
    if (pending.current) return
    if (expanded) return expand(false)
    const field = input.current?.form
    if (field) foldSticker(field, origin)
    close()
  }
  const title = titles[kind]
  const valid = !!name.trim() && !busy
  async function submit() {
    if (!valid || pending.current) return
    pending.current = true
    setBusy(true)
    report(undefined)
    const position = { capId, ...(parentId && {parentId}), col, row }
    const request: Creation = kind === 'desk' ? {kind:'createFolderCap',name,...(parentId && {parentId})}
      : kind === 'url' ? {kind:'createWebSticker',url:name,...position}
      : {kind:'createRealSticker',title:name,createKind:kind,...position}
    let tile: string | undefined
    const paper = steadyDesk(input.current?.form)
    const failure = await create(request, id => { tile = id;paper?.identify(id) }).finally(paper?.release)
    if (!failure) {
      const form = input.current?.form
      close()
      if (tile && form) landSticker(form, tile)
      return
    }
    pending.current = false
    report(failure)
    setBusy(false)
  }
  const label = kind === 'url' ? t('spatial.mod.address') : t('create.field.name')
  return <DeskFold inline className="nv-create-item" origin={origin} title={title} busy={busy} close={dismiss}>
    <div className="nv-found-name">
      <form className="nv-desk-name" onSubmit={event=>{event.preventDefault();void submit()}}>
        <Input ref={input} disabled={busy} value={name} onChange={event=>{setName(event.target.value);report(undefined)}}
          autoComplete="off" aria-label={label}
          placeholder={kind === 'url' ? label : t('create.name.placeholder')} onFocus={()=>expand(false)}/>
        <div className="nv-item-actions">
          {createKind || kind==='desk' ? <span>{glyph(kind==='desk'?'folder':icons[kind],16)}{title}</span> :
            <Button variant="plain" className="nv-sticker-kind" disabled={busy} aria-expanded={expanded}
              title={t('spatial.mod.type')} onClick={()=>expand(!expanded)}>
              {glyph(icons[kind],16)}{title}{glyph('down',12)}
            </Button>}
          <Button type="submit" variant="plain" className="nv-name-confirm" aria-label={t('create.ok')} disabled={!valid}>{glyph('arrow',16)}</Button>
        </div>
      </form>
      {expanded && <div className="nv-kind-grid" ref={options} role="group" aria-label={t('spatial.mod.type')}
        onKeyDown={event=>{
          if(event.key!=='ArrowUp' && event.key!=='ArrowDown')return
          event.preventDefault()
          const rows=Array.from(event.currentTarget.querySelectorAll('button'))
          const at=rows.indexOf(document.activeElement as HTMLButtonElement)
          rows[(at+(event.key==='ArrowUp'?-1:1)+rows.length)%rows.length]?.focus()
        }}>
        {kinds.map(value=><Button key={value} variant="plain" data-kind={value}
          aria-pressed={kind===value} onClick={()=>select(value)}>
          {glyph(icons[value],16)}{titles[value]}{kind===value&&glyph('check',15)}
        </Button>)}
        {presets && <Button variant="plain" data-kind="presets" onClick={presets}>{glyph('grid',16)}{t('spatial.hall.scheme')}</Button>}
      </div>}
    </div>
    {error && <p role="alert">{error}</p>}
  </DeskFold>
}
