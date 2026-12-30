import { referenceLimit } from 'noven-protocol'
import { useEffect, useRef, useMemo } from 'react'
import type { LinkedChat } from 'noven-protocol'
import { Reconnect } from './Reconnect.tsx'
import { WorkingFolder } from './WorkingFolder.tsx'
import { glyph, Button } from '../ui/primitives.tsx'
import { agentLabel } from './Library.tsx'
import { ChatFrame } from './ChatFrame.tsx'
import type { ThreadProps } from './Panel.tsx'
import { Composer, quoteTo } from './Composer.tsx'
import { deliveryLabel, waitingForHost } from './readback.ts'
import { useOriginal } from './useOriginal.ts'
import { References, referenceText,useStaleReferences } from './References.tsx'
import { Transcript } from './Transcript.tsx'
import { originalRows } from './Activity.tsx'
import { words as t } from './words.ts'

export function OriginalThread({
  root,
  chat,
  onLink,
  desk,
  navigation,
  point,
  clearPoint,
  refs,
  pin,
  caret,
  queued,
  scope,
}: ThreadProps & { chat: LinkedChat; onLink(links: LinkedChat[], id: string): void }) {
  const { page, draft, reload, submit, failure, edit, dismiss, recover,canRecover,textOnly, reason, acknowledge } = useOriginal(
    root,
    chat,
    scope,
    queued,
    !!refs.length,
  )
  const rows = useMemo(() => originalRows(page), [page])
  const busy = !page?.reconnect && (draft.pending.some(waitingForHost) || page?.state === 'working')
  /* [设计意图] 关联同一场对话的项目共用原记录，待确认事件没有项目编号。只有本项目
   * 发言的回执才能点亮贴纸、提醒操作，不能因为两边读到同一行就同时催办。 */
  const request = draft.pending.find((p) => p.stage === 'permission' || p.stage === 'question')
  const attention = request?.stage === 'question' ? t.waitingAnswer : request ? t.waitingApproval : ''
  const input = useRef<HTMLTextAreaElement>(null)
  const received = useRef<typeof point>()
  const stale=useStaleReferences({desk,refs})
  const suffix = stale.length||refs.length>referenceLimit?undefined:referenceText({ desk, root, refs })
  useEffect(() => {
    if (draft.sending || !point || received.current === point) return
    received.current = point
    edit([draft.text, point.text].filter(Boolean).join('\n') + '\n')
    clearPoint()
    input.current?.focus()
  }, [point, draft.sending])
  useEffect(() => {
    if (refs.length) input.current?.focus()
  }, [refs])
  const needsAttachments=draft.referenced&&!refs.length
  async function send(steer: boolean) {
    if(needsAttachments)return
    const addresses = referenceText({ desk, root, refs })
    if (addresses === undefined || addresses !== suffix) return
    if (await submit(steer, addresses,refs)) pin((current) => current.filter((ref) => !refs.includes(ref)))
  }
  return (
    <ChatFrame
      navigation={navigation}
      title={page?.reconnect?.title ?? chat.title}
      working={!!busy}
      alert={draft.notSaved ? t.draftRisk : failure ? t.offlineChat : page?.reconnect ? t.nowReadOnly :
        draft.issue || draft.uncertain || draft.pending.some(item=>item.stage==='unseen') || draft.returned.length ?
          t.checkReply : attention}
      refresh={reload}
      quote={draft.sending ? undefined : quoteTo(input, edit)}
    >
      <Transcript
        desk={desk}
        directory={chat.directory}
        limited={page?.limited}
        empty={!page && !failure && <small>{t.fetching}</small>}
      >
        {rows}
      </Transcript>
      <Composer history={page?.reconnect ? undefined : page?.entries}
        context={{desk,root,refs,pin,caret}} allowReferences
        contextLine={<WorkingFolder path={chat.directory || t.unknown}
          original={{same:chat.directory===root,known:!!chat.directory}}/>}
        input={input}
        value={draft.text}
        edit={edit}
        send={(steer) => void send(steer)}
        label={t.reply}
        disabled={needsAttachments || !page || !!page.reconnect || !!failure || draft.uncertain || suffix === undefined}
        sending={draft.sending}
        busy={busy}
        steer
        limit={16000}
        extraLength={suffix?.length ?? 0}
        above={
          <>
            {page?.reconnect && !failure && <Reconnect
              root={root} saved={chat} current={page.reconnect} onLink={onLink} refresh={reload}
            />}
            {draft.notSaved && <div role="alert">{t.dataFull}</div>}
            {draft.pending.length > 0 && (
              <div className="nv-chat-outbox" role="status">
                {draft.pending.map((item) => (
                  <div key={item.ticket}>
                    <small className={item === request ? 'nv-status-line' : undefined} data-working={item === request || undefined}>
                      {deliveryLabel(item)}
                    </small>
                    <span title={item.text}>{item.text.slice(0, 120)}</span>
                    {item.stage === 'unseen' && (
                      <>
                        {!item.detached && <Button size="sm" onClick={reload}>
                          {t.refresh}
                        </Button>}
                        <Button size="sm" onClick={() => acknowledge(item)}>
                          {t.checked}
                        </Button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
            {draft.returned.length > 0 && (
              <div className="nv-chat-outbox" role="status">
                {draft.returned.map((item) => (
                  <div key={item.ticket}>
                    <small>{reason(item)}</small>
                    <span title={item.text}>{item.text.slice(0, 120)}</span>
                    <Button
                      size="sm"
                      disabled={!canRecover(item)}
                      onClick={() => {
                        const held=recover(item)
                        if(held)pin(held)
                        input.current?.focus()
                      }}
                    >
                      {t.recover}
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {failure ? (
              <div role="alert">
                {failure}{' '}
                <Button size="sm" onClick={reload}>
                  {t.retry}
                </Button>
              </div>
            ) : draft.issue ? (
              <div role="alert">
                {draft.issue}
                <Button size="sm" aria-label={draft.uncertain ? t.checked : t.close} onClick={dismiss}>
                  {draft.uncertain ? t.checked : glyph('x', 14)}
                </Button>
              </div>
            ) : (
              busy && !draft.pending.length && (
                <div role="status" className="nv-status-line" data-working>{t.waiting}</div>
              )
            )}
            {suffix === undefined && <div role="alert">{t.invalid}</div>}
            {needsAttachments&&<div role="alert">{t.reattach} <Button size="sm" onClick={textOnly}>{t.textOnly}</Button></div>}
            <References desk={desk} refs={refs} pin={pin} original stale={stale} />
          </>
        }
      >
        <span className="nv-host-name"><bdi>{agentLabel(page?.reconnect?.agent ?? chat.agent)}</bdi> · {t.host}</span>
      </Composer>
    </ChatFrame>
  )
}
