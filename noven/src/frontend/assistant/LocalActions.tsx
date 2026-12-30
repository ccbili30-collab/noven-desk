import { ActionButton } from '../ui/Actions.tsx'
import { useState } from 'react'
import type { AssistantChoice, ConversationView } from 'noven-protocol'
import { glyph, Button, Menu, Modal } from '../ui/primitives.tsx'
import { words as t } from './words.ts'

type Session = Pick<ConversationView, 'running' | 'current'>

type Selection = {
  active: AssistantChoice[]
  provider: AssistantChoice | undefined
  busy: boolean
  disabled: boolean
  writes:boolean
  setWrites(next:boolean):void
  select(id: string): void
}

// Inspecting another executor should never stop a live turn. The author can
// cancel and stay exactly where they were, including queued drafts.
export function ProviderMenu({ active, provider, busy, disabled, select,writes,setWrites }: Selection) {
  const [menu, setMenu] = useState(false)
  const [choice, choose] = useState('')
  const selected = active.find((item) => item.id === choice)
  const tools=provider && provider.kind!=='text'
  const caption=[provider?.title??t.choose,tools?(writes?t.edit:t.readOnly):''].filter(Boolean).join(' · ')
  function change(key: string) {
    setMenu(false)
    if(disabled)return
    if(tools && key==='writes'){setWrites(true);return}
    if(tools && key==='read'){setWrites(false);return}
    const id=key.slice(6)
    if (provider?.id === id) return
    if (busy) choose(id)
    else select(id)
  }
  return (
    <>
      <Menu
        portal
        open={menu}
        anchor={
          <ActionButton action="changeAgent" label={t.turn} aria-haspopup="menu" aria-expanded={menu}
            className="nv-agent-choice" disabled={disabled} trailing data-writes={tools && writes || undefined}
            caption={<><bdi>{provider?.title??t.choose}</bdi>{tools && <span> · {writes?t.edit:t.readOnly}</span>}</>}
            title={caption+(busy?' · '+t.stopBefore:writes?' · '+t.confirm:'')} onClick={()=>setMenu(!menu)}/>
        }
        items={[
          ...active.map((row) => ({
          id:'agent:'+row.id, label:row.title, ...(row.id===provider?.id && {icon:glyph('check')}),
          })),
          ...(tools?[
            {id:'permissions',type:'separator' as const},
            {id:'read',label:t.readOnly,...(!writes && {icon:glyph('check')})},
            {id:'writes',label:t.edit,...(writes && {icon:glyph('check')})},
          ]:[])
        ]}
        onClose={() => setMenu(false)}
        onSelect={change}
      />
      {selected && (
        <Modal
          open
          title={t.changeAgent}
          closeLabel={t.close}
          onClose={() => choose('')}
          footer={
            <>
              <Button onClick={() => choose('')}>{t.cancel}</Button>
              <Button
                variant="primary"
                disabled={disabled}
                onClick={() => {
                  choose('')
                  select(selected.id)
                }}
              >
                {busy ? t.stopAndSwitch : t.changeAgent}
              </Button>
            </>
          }
        >
          <p>
            {provider?.title} → {selected.title}
          </p>
          <p>{busy ? t.stopBefore : t.original}</p>
        </Modal>
      )}
    </>
  )
}

export function ApprovalRequests({
  running,
  decide,
}: Pick<Session, 'running'> & { decide(id: string, allowed: boolean): void }) {
  if (!running?.questions.length) return null
  return (
    <div className="nv-requests">
      {running.questions.map((q) => (
        <div key={q.id} className="nv-chat-consent">
          <strong>{t.question}</strong>
          <p>{q.reason}</p>
          <Button onClick={() => decide(q.id, false)}>{t.deny}</Button>
          <Button variant="accent" onClick={() => decide(q.id, true)}>
            {t.allow}
          </Button>
        </div>
      ))}
    </div>
  )
}

export function WaitingDrafts({
  running,
  current,
  disabled,
  restore,
}: Session & { disabled: boolean; restore(text: string, id: string): void }) {
  if (running)
    return running.queued ? (
      <details className="nv-draft-list">
        <summary>
          {glyph('clock', 14)}
          {running.queued} {t.inQueue}
          {glyph('down', 13)}
        </summary>
        {running.queuedText?.map((text, i) => (
          <small key={i}>{text}</small>
        ))}
      </details>
    ) : null
  if (!current?.drafts?.length) return null
  return (
    <details className="nv-draft-list">
      <summary>
        {glyph('undo', 14)}
        {current.drafts.length} {t.savedDrafts}
        {glyph('down', 13)}
      </summary>
      {disabled && <small>{t.draftHelp}</small>}
      {current.drafts.map((saved) => (
        <Button variant="plain"
          type="button"
          key={saved.id}
          className="nv-chat-chip"
          disabled={disabled}
          onClick={(e) => {
            e.currentTarget.closest('details')?.removeAttribute('open')
            restore(saved.text, saved.id)
          }}
        >
          {saved.text.slice(0, 140)}
        </Button>
      ))}
    </details>
  )
}
