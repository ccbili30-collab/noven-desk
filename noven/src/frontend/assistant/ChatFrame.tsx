import { createContext, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Divider,useChatLayout } from './Divider.tsx'
import { ActionButton,actionItem } from '../ui/Actions.tsx'
import { glyph, Button, Menu, type MenuEntry } from '../ui/primitives.tsx'
import { needsFullWidth, type ChatSurface } from './placement.ts'
import { useDeskCard } from './useDeskCard.ts'
import { words as t } from './words.ts'
import './frame.css'

export interface Navigation {
  notice: string
  surface: ChatSurface
  attention?: { title: string; open(): void }
  showHistory(): void
  create(): void
  discover(): void
  manage(): void
  close(): void
}

interface FrameProps {
  navigation: Navigation
  title: string
  working?: boolean
  alert?: string
  issues?: string[]
  back?: (() => void) | undefined
  refresh?: (() => void) | undefined
  events?: { title: string; open(): void } | undefined
  children: ReactNode
  quote?: ((text: string) => void) | undefined
}

export const ThreadActions = createContext<{
  finding: boolean
  hideFind(): void
  revealDocument(): void
  revealDraft(): void
  quote?: ((text: string) => void) | undefined
}>({ finding: false, hideFind: () => {}, revealDocument: () => {}, revealDraft: () => {} })

/** Header actions are independent of the active transcript's transport. */
export function ChatFrame({ navigation: nav, title, back, refresh, children, quote, events, working, alert, issues = [] }: FrameProps) {
  const [menu, setMenu] = useState(false)
  const [finding, find] = useState(false)
  const { placement, place, folded, fold, cardKey, revealDocument } = nav.surface
  const shown = folded ? 'float' : placement
  const focused = shown === 'focus'
  const floating = shown === 'float'
  const frame = useRef<HTMLElement>(null)
  const compact = useChatLayout(frame, nav.surface)
  const fillsDesk = focused || (compact && shown === 'split')
  const card = useDeskCard(frame,cardKey,floating,folded)
  const sticker = useRef<HTMLButtonElement>(null)
  const changedFold = useRef(folded)
  const manualFold = useRef(false)
  // Only a deliberate fold or opening the sticker may take the writer's caret.
  useLayoutEffect(() => {
    if (folded === changedFold.current) return
    changedFold.current = folded
    if (folded && !manualFold.current) return
    if (!folded && placement==='split' && !needsFullWidth(frame.current)) return
    manualFold.current = false
    const target = folded ? sticker.current :
      frame.current?.querySelector<HTMLElement>('.nv-compose textarea, .nv-chat-list input') ??
        frame.current?.querySelector<HTMLElement>('.nv-thread-title')
    target?.focus({preventScroll:true})
  },[folded,placement])
  // Keep context stable while editing. A quote uses the latest editor and draft
  // even if the author already had a reply selected before typing.
  const actions = useRef({ quote })
  useLayoutEffect(() => { actions.current = { quote } })
  function showFind() {
    if (finding) frame.current?.querySelector<HTMLInputElement>('.nv-chat-find input')?.select()
    else find(true)
  }
  const hideFind = useCallback(() => {
    find(false)
    const host = frame.current
    const target =
      host?.querySelector<HTMLElement>('.nv-compose textarea') ?? host?.querySelector<HTMLElement>('.nv-chat-log')
    target?.focus({ preventScroll: true })
  }, [])
  const canQuote = !!quote
  const context = useMemo(
    () => ({
      finding,
      hideFind,
      revealDocument,
      revealDraft: () => fold(false),
      quote: canQuote ? (value: string) => actions.current.quote?.(value) : undefined,
    }),
    [finding, hideFind, revealDocument, canQuote, fold],
  )
  const problems = [...new Set([nav.notice,...issues].filter(Boolean))]
  const issue = alert || (nav.attention && t.waitingApproval) || (problems.length ? t.checkThread : '')
  const hint = [issue || (working && t.inProgress), title].filter(Boolean).join(' · ')
  const options: MenuEntry[] = [
    actionItem('focus'),
    actionItem('sideBySide',{id:'split', label:compact?t.wideSplit:focused?t.sideBySide:t.split}),
    actionItem('floatChat',{id:'float'}),
    {id:'layout-end',type:'separator'},
    actionItem('create',{id:'new',label:t.add}),
    actionItem('originals'),
  ]
  if(!back)options.push(actionItem('search',{id:'find',label:t.find}))
  if(events)options.push(actionItem('events',{label:events.title}))
  if(refresh)options.push(actionItem('refresh',{id:'reload',label:t.refresh}))
  options.push(actionItem('settings',{id:'manage',label:t.manage}))
  if (floating) options.push(actionItem('close'))
  return (
    <aside
      ref={frame}
      className="nv-chat"
      data-placement={shown}
      data-folded={folded || undefined}
      aria-label={t.message}
      onKeyDown={(e) => {
        if (
          !back &&
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'f' &&
          !e.altKey &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault()
          e.stopPropagation()
          showFind()
        }
        if (e.key === 'Escape' && !e.nativeEvent.isComposing && !menu && !e.defaultPrevented) {
          if (finding || back || focused || (shown==='split' && needsFullWidth(frame.current))) {
            e.preventDefault()
            e.stopPropagation()
            if (finding) hideFind()
            else if (back) back()
            else revealDocument()
          }
        }
      }}
    >
      {shown === 'split' && <Divider />}
      {floating && folded &&
        <ActionButton ref={sticker} action="unfoldChat" className="nv-mini-chat" hit={36}
          label={t.unfold+' · '+hint} title={hint}
          data-alert={!!issue || undefined} data-working={(!issue && working) || undefined}
          caption={issue || title}
          onPointerDown={e=>card.drag('card',e)} onKeyDown={e=>card.nudge('card',e)}
          onClick={()=>fold(false)}/>}
      <header data-window-drag={!floating?'':undefined}
        tabIndex={floating?0:undefined} title={floating?t.moveChat:undefined}
        onKeyDown={e=>card.nudge('card',e)}
        onPointerDown={e=>{
          if (e.target===e.currentTarget || (e.target as Element).closest('.nv-thread-title')) card.drag('card',e)
        }}>
        <ActionButton action={back?'back':'conversations'} className="nv-thread-title"
          caption={title} trailing={!back} title={back?t.back:title} onClick={back??nav.showHistory}/>
        <Menu
          portal
          open={menu}
          selectedId={placement}
          align="end"
          items={options}
          onClose={() => setMenu(false)}
          anchor={
            <ActionButton action={fillsDesk?'focus':floating?'floatChat':'sideBySide'}
              className="nv-layout-menu" label={t.options} title={t.chatLayout} aria-haspopup="menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}/>
          }
          onSelect={(id) => {
            setMenu(false)
            if (id==='focus' || id==='float' || id==='split') place(id)
            if (id==='close') nav.close()
            if (id === 'new') nav.create()
            if (id === 'find') showFind()
            if (id === 'events') events?.open()
            if (id === 'manage') nav.manage()
            if (id === 'originals') nav.discover()
            if (id === 'reload') refresh?.()
          }}
        />
        <ActionButton action={floating?'tuckChat':'close'} onClick={floating?()=>card.tuck(()=>{manualFold.current=true;fold(true)}):nav.close}/>
      </header>
      {nav.attention && !back && (
        <Button variant="plain" className="nv-chat-pending" onClick={nav.attention.open}>
          <span>{nav.attention.title}</span>
          {t.waitingApproval}
          {glyph('right')}
        </Button>
      )}
      <ThreadActions.Provider value={context}>{children}</ThreadActions.Provider>
      {!!problems.length && <div className="nv-thread-issues">
        {problems.map(item => <p role="alert" key={item}>{item}</p>)}
      </div>}
      {floating && !folded && <div className="nv-card-resize" role="group" aria-label={t.sizeChat}
        tabIndex={0} title={t.sizeChat} onPointerDown={e=>card.drag('corner',e)}
        onKeyDown={e=>card.nudge('corner',e)}/>}
    </aside>
  )
}
