import { useIssues } from './useIssues.ts'
import { WorkingFolder } from './WorkingFolder.tsx'
import { Composer, quoteTo } from './Composer.tsx'
import {locationOf} from './draft-address.ts'
import { useAttachmentReminder,useLocalDraft } from './outbox.ts'
import { Reply, Transcript } from './Transcript.tsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { referenceLimit, type AssistantChoice, type ConversationView, type WorkspaceReference } from 'noven-protocol'
import type { ThreadProps } from './Panel.tsx'
import { deskReference } from '../canvas/desk-context.ts'
import { EventLog } from '../engineering/EventLog.tsx'
import { labels } from '../engineering/locales.ts'
import { ApprovalRequests, ProviderMenu, WaitingDrafts } from './LocalActions.tsx'
import { glyph, Button } from '../ui/primitives.tsx'
import { ChatFrame } from './ChatFrame.tsx'
import { Attachment } from './Attachment.tsx'
import { Reference, References,useStaleReferences } from './References.tsx'
import { ready, request } from './api.ts'
import { words as t } from './words.ts'

interface Props extends ThreadProps {
  title: string
  id: string
  providers: AssistantChoice[]
  created(id: string): void
}

// Reopening can resolve the assistant after the first keystroke. Only the
// provisional selection may be dropped if this thread turns out to be text-only.
// Its lifetime follows the draft across switches, without entering storage or the wire.
const provisional = new WeakSet<WorkspaceReference>()

export function LocalThread({
  desk,
  root,
  scope,
  id,
  title,
  point,
  clearPoint,
  providers,
  refs,
  pin,
  caret,queued,
  navigation,
  created,
}: Props) {
  const key = scope + '.local.' + id
  const [events, showEvents] = useState(false)
  const mounted = useRef(true)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (!id) return
    const active = { root, id }
    desk.conversation.set(active)
    return () => {
      if (desk.conversation.getSnapshot() === active) desk.conversation.set(undefined)
    }
  }, [desk, root, id])
  const { draft: box, update, store } = useLocalDraft(key)
  const { text: draft, provider: chosen, draftId, uncertain } = box
  useAttachmentReminder(box,!!refs.length,update)
  const choose = (provider: string) => update({ provider })
  const [state, setState] = useState<ConversationView>({ rows: [] })
  const [writes, setWrites] = useState(false)
  const [switching, setSwitching] = useState(false)
  const sending = switching || box.sending
  const { issues, finish } = useIssues()
  function edit(text: string, source = draftId) {
    if (store.getSnapshot().sending) return
    // Snapshot the first visible target, once. Browsing while writing never changes it.
    if (!draft && text && (tools || loading) && !refs.length && !source && !box.referenced) {
      const frame = desk.desks.current(desk.projectFocus.getSnapshot()?.sessionId, root)
      const selected = frame && deskReference(frame)
      if (selected && (selected.path || selected.stickerId || selected.desk || selected.room || selected.unavailable)) {
        if (loading) provisional.add(selected)
        pin([selected])
      }
    }
    if (!text && refs.some(item=>item.kind==='selection')) pin(rows=>{
      const explicit=rows.filter(item=>item.kind!=='selection')
      const selected=rows.find(item=>item.kind==='selection')
      return selected?.room && explicit.length?[locationOf(selected),...explicit]:explicit
    })
    update({ text,...(!text&&{referenced:false}), draftId: text ? source : '', provider: provider?.id || chosen })
  }
  const input = useRef<HTMLTextAreaElement>(null)
  const received = useRef<typeof point>()
  useEffect(() => {
    if (!point || sending || point === received.current) return
    // A synchronous draft update can render again before the parent releases this selection.
    received.current = point
    const next = (draft && draft + '\n') + point.text + '\n'
    edit(next)
    clearPoint()
    input.current?.focus()
  }, [point, sending, id, draft, clearPoint])
  const snapshot = useRef(0)
  const { current, running } = state
  const active = providers.filter(ready)
  const preferred = running?.agent ?? (chosen || current?.agent)
  const loading = !!id && !current
  const provider = loading
    ? undefined
    : preferred
      ? active.find((row) => row.id === preferred)
      : id
        ? undefined
        : active[0]
  // A new draft belongs to the first selected program until the author chooses another one.
  // Disabling a program must never retarget a pending message, its references or its write request.
  useEffect(() => {
    if (!id && !chosen && provider) choose(provider.id)
  }, [id, chosen, provider])
  useEffect(() => {
    setWrites(false)
  }, [provider?.id])
  const tools = !!provider && provider.kind !== 'text'
  useLayoutEffect(() => {
    if (!provider) return
    const pending = refs.find(ref => provisional.has(ref))
    if (!pending) return
    provisional.delete(pending)
    if (provider.kind === 'text') pin(current => current.filter(item => item !== pending))
  }, [refs, pin, provider])
  const stale=useStaleReferences({desk,refs})
  const [acknowledged,setAcknowledged]=useState('')
  const needsAttachments=!refs.length && (box.referenced || !!draftId && acknowledged!==draftId && current?.drafts?.some(item=>item.id===draftId&&item.referenced))
  const archived = current?.archived

  const read = useCallback(async () => {
    const stamp = ++snapshot.current
    try {
      const data = await request<ConversationView>('read', { root, sessionId: id || undefined, detailOnly: true })
      if (mounted.current && stamp === snapshot.current) {
        if (id && data.current?.sessionId !== id) throw new Error(t.invalid)
        if(!data.running&&!store.getSnapshot().sending){
          for(const key of queued.keys())if(!data.current?.drafts?.some(row=>row.id===key))queued.delete(key)
        }
        finish('read')
        setState(data)
      }
    } catch (e) {
      if (mounted.current && stamp === snapshot.current) finish('read',e)
    }
  }, [root, id, finish])
  useEffect(() => {
    if (!id) return
    void read()
    const stop = desk.chatRevision.subscribe(() => void read())
    return () => {
      stop()
      snapshot.current++
    }
  }, [id, read, desk])
  useEffect(() => {
    if (refs.length) {
      input.current?.focus()
    }
  }, [refs])

  async function action(op: 'approve' | 'stop' | 'archive', fields: object = {}) {
    try {
      await request(op, { root, sessionId: id, ...fields })
      finish(op)
      await read()
    } catch (e) {
      finish(op,e)
    }
  }
  async function switchTo(next: string) {
    if (sending || next === provider?.id) return
    setSwitching(true)
    try {
      if (running) {
        await request('stop', { root, sessionId: id })
        finish('stop')
        await read()
      }
      if (!mounted.current) return
      choose(next)
      setWrites(false)
    } catch (reason) {
      finish('stop',reason)
    } finally {
      setSwitching(false)
    }
  }
  async function send() {
    if (
      (!tools && refs.length) ||
      !provider ||
      !draft.trim() ||
      sending ||
      store.getSnapshot().sending ||
      uncertain || needsAttachments || stale.length || refs.length>referenceLimit ||
      archived
    )
      return
    update({ sending: true, issue: '' })
    try {
      // A view grants no file. Once the writer starts a draft, never fetch a new
      // selection on send, even if the visible pane now contains another file.
      const frame=desk.desks.current(desk.projectFocus.getSnapshot()?.sessionId,root)
      const view=frame&&{kind:'selection' as const,root,label:title||t.message,room:'',viewId:frame.viewId}
      const addressed=view&&refs.length<referenceLimit&&!refs.some(ref=>ref.kind==='selection')?[...refs,view]:refs
      const ticket=draftId||crypto.randomUUID()
      const { sessionId } = await request<{ sessionId: string }>('send', {
        root,
        sessionId: id || undefined,
        text: draft,
        draftId:ticket,
        agent: provider.id,
        writable: tools && writes,
        refs: tools ? addressed : [],
      })
      if(running&&refs.length)queued.set(ticket,refs)
      else queued.delete(ticket)
      if (mounted.current) setWrites(false)
      pin((current) => current.filter((ref) => !refs.includes(ref)))
      if (!id && sessionId) created(sessionId)
      update({ text: '', draftId: '', provider: provider.id, sending: false, referenced:false })
      if (sessionId === id && mounted.current) await read()
    } catch (e) {
      const ambiguous = e instanceof TypeError || e instanceof SyntaxError
      update({ sending: false, issue: ambiguous ? '' : (e as Error).message, uncertain: ambiguous })
    }
  }

  const rows = useMemo(
    () =>
      (current?.entries ?? []).map((item) => (
        <Reply key={item.seq} compareKey={String(item.seq)} role={item.role} text={item.text}>
          {item.references?.map((ref, i) => (
            <Reference key={i} item={{ ...ref, root, kind: 'reference' }} desk={desk} />
          ))}
          {item.attachments.map((file, index) => (
            <Attachment key={[id, file.id, index].join('/')} root={root} sessionId={id} file={file} />
          ))}
        </Reply>
      )),
    [current?.entries, root, id, desk],
  )
  return (
    <ChatFrame
      navigation={navigation}
      title={current?.title || title}
      issues={state.problem ? [...issues,state.problem] : issues}
      working={!!running}
      alert={box.notSaved ? t.draftRisk : running?.questions.length ? t.waitingApproval :
        box.issue || uncertain || current?.incomplete && !running ? t.checkReply : ''}
      events={id ? { title: labels.event.thread, open: () => showEvents(true) } : undefined}
      refresh={id ? () => void read() : undefined}
      quote={archived || sending || !active.length ? undefined : quoteTo(input, edit)}
    >
      {state.warning && <p role="status">{t.missingHistory}</p>}
      <Transcript
        key={id}
        desk={desk}
        directory={root}
        empty={
          loading ? (
            <small>{t.fetching}</small>
          ) : (
            !current &&
            !running && (
              <div className="nv-chat-welcome">
                {glyph('assistant', 26)}
                <strong>{active.length ? t.newTitle : t.message}</strong>
                <span>{active.length ? t.original : t.noProviders}</span>
                <Button variant="outline" onClick={navigation.discover}>
                  {t.originals}
                </Button>
                {!active.length && (
                  <Button variant="outline" onClick={navigation.manage}>
                    {t.chooseConnection}
                  </Button>
                )}
              </div>
            )
          )
        }
        status={
          <>
            {running && (
              <>
                {!!running.receipts?.length && (
                  <div className="nv-turn-receipts">
                    {running.receipts.map((text, i) => (
                      <small key={i}>{text}</small>
                    ))}
                  </div>
                )}
                {running.text && <Reply role="assistant" text={running.text} pending />}
              </>
            )}
            {!running && current?.incomplete && current.entries.at(-1)?.role !== 'receipt' && (
              <small>{t.incomplete}</small>
            )}
          </>
        }
      >
        {rows}
      </Transcript>
      <ApprovalRequests
        running={running}
        decide={(question, allowed) => void action('approve', { question, allowed })}
      />
      {archived ? (
        <Button onClick={() => void action('archive', { archived: false })}>{t.restore}</Button>
      ) : !active.length && !running && !draft && !refs.length ? (
        current && <Button onClick={navigation.manage}>{t.chooseConnection}</Button>
      ) : (
        <Composer history={current?.entries}
          context={{desk,root,refs,pin,caret}} allowReferences={tools}
          contextLine={<WorkingFolder path={root} live={!!running}
            model={running ? running.reportedModel :
              current && provider?.id === current.agent && !current.incomplete ? current.reportedModel : undefined}/>}

          value={draft}
          edit={edit}
          label={t.placeholder}
          input={input}
          limit={128000}
          sending={sending}
          send={() => void send()}
          busy={!!running}
          activity={running?.activity}
          stop={() => void action('stop')}
          disabled={!provider || refs.length>referenceLimit || uncertain || !!needsAttachments || !!stale.length || (!tools && !!refs.length)}
          above={
            <>
              {uncertain && (
                <div role="alert">
                  {t.checkLocal}{' '}
                  <Button size="sm" onClick={() => update({ uncertain: false })}>
                    {t.checked}
                  </Button>
                </div>
              )}
              {box.notSaved && <div role="alert">{t.dataFull}</div>}
              {box.issue && <div role="alert">{box.issue}</div>}
              <WaitingDrafts
                running={running}
                current={current}
                disabled={sending || !!draft.trim() || !!refs.length}
                restore={(text, id) => {
                  const previous=queued.get(id)
                  if(previous)pin(previous)
                  setAcknowledged('')
                  edit(text, id)
                  input.current?.focus()
                }}
              />
              <References desk={desk} refs={refs} pin={pin} stale={stale}/>
              {!!stale.length&&<small role="alert">{t.invalid}</small>}
              {needsAttachments&&<div role="alert">{t.reattach} <Button size="sm" onClick={()=>{setAcknowledged(draftId);update({referenced:false})}}>{t.textOnly}</Button></div>}
              {!loading && !tools && refs.length > 0 && <small>{t.needsTools}</small>}
              {!provider && !running && !loading && <small>{t.unavailable}</small>}
            </>
          }
        >
          <ProviderMenu
            active={active}
            provider={provider}
            busy={!!running} writes={writes} setWrites={setWrites}
            disabled={loading || sending}
            select={(value) => void switchTo(value)}
          />
        </Composer>
      )}
      {events && id && <EventLog root={root} sessionId={id} close={() => showEvents(false)} />}
    </ChatFrame>
  )
}
