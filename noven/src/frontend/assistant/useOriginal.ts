import { useEffect, useState } from 'react'
import type { LinkedChat, OriginalPage, OriginalSubmission, OriginalVerdict, WorkspaceReference } from 'noven-protocol'
import { request } from './api.ts'
import { emptyDraft, outboxes, useAttachmentReminder, type Draft } from './outbox.ts'
import { words as t } from './words.ts'

import { type Pending, authored, receipts, waitingForHost, reconcile, settle } from './readback.ts'

interface OriginalDraft extends Draft {
  pending: Pending[]
  returned: Pending[]
  changed: number
}

const useOriginalDraft = outboxes<OriginalDraft>(
  (value) => {
    const uncertain = !!value.sending || !!value.uncertain
    const pending = receipts(value.pending)
    // Older receipts still have their insertion order, even without a position in a limited history.
    pending.forEach((item, index) => { item.serial ??= index + 1 })
    return {
      ...emptyDraft,
      changed: 0,
      referenced: value.referenced === true,
      uncertain,
      issue: uncertain ? t.verify : '',
      text: typeof value.text === 'string' ? value.text : '',
      pending,
      returned: receipts(value.returned),
    }
  },
  (draft) => {
    const { text, sending, pending, returned, uncertain, referenced } = draft
    if (!text && !sending && !pending.length && !returned.length && !uncertain) return
    return { text, uncertain: sending || uncertain, pending, returned, ...(referenced && { referenced }) }
  },
)

function describe(status: string) {
  switch (status) {
    case 'failure':
      return t.unsuccessful
    case 'cancellation':
      return t.stopped
    case 'fenced':
      return t.changed
    case 'refused':
      return t.refused
    case 'success':
      return ''
    default:
      return t.lost
  }
}

/** Subscribe only while this thread is onscreen. A busy host supplies progress, not a replayable local transcript. */
export function useOriginal(root: string, chat: LinkedChat, scope: string, queued:Map<string,WorkspaceReference[]>,hasFiles:boolean) {
  const { id, agent, directory, workspace } = chat
  const destination = { root, id, agent, directory, workspace }
  const key = scope + '.outbox.' + id
  const { draft, store, update } = useOriginalDraft(key)
  useAttachmentReminder(draft,hasFiles,update)
  const [page, show] = useState<OriginalPage>()
  const [failure, fail] = useState('')
  const [revision, refresh] = useState(0)
  const reload = () => refresh((n) => n + 1)
  useEffect(() => {
    let live = true,
      timer: number | undefined,
      index = 0
    const controller = new AbortController()
    const attempts = new Map<string, number>()
    async function read() {
      if (!live || document.hidden) return
      try {
        const before = store.getSnapshot().pending.filter(row => !row.detached)
        const checking = before.filter(row => row.checking && !waitingForHost(row)).map(row => row.ticket)
        const watching = before.filter(waitingForHost).map(row => row.ticket)
        // Legacy positions alone cannot identify an assistant. Never reserve an old
        // ticket in a different assistant's order simply because it was in this draft.
        const unbound = before.filter(row => !row.binding).map(row => row.ticket)
        const next = await request<OriginalPage>('originalRead', { ...destination, checking, watching, unbound }, controller.signal)
        if (!live) return
        show((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
        fail('')
        if (next.reconnect) return
        // Only reconcile tickets already acknowledged before this history read.
        // A successful wait below triggers a fresh read, never another send.
        const { pending: held } = store.getSnapshot()
        const checked = reconcile(held, next, attempts)
        if (checked.length !== held.length || checked.some((item, i) => held[i] !== item))
          update({ pending: checked })
        const pending = checked.filter(waitingForHost)
        let finished = false
        if (pending.length) {
          const entry = pending[index++ % pending.length]!
          const result = await request<OriginalVerdict>('originalWait', { ...destination, ticket: entry.ticket }, controller.signal)
          if (!live) return
          const current = store.getSnapshot()
          if (result.status !== 'timed_out') {
            finished = true
            const issue = describe(result.status)
            if(!issue)queued.delete(entry.ticket)
            const { returned, uncertain } = current
            update({
              pending: settle(current.pending, entry, result.status),
              ...(issue && entry.text && { returned: [...returned, {
                ticket: entry.ticket, text: authored(entry), stage: result.status,
                ...(entry.bodyLength && { bodyLength: entry.bodyLength }),
              }] }),
              ...(issue && !uncertain && (!entry.text || issue === t.lost) && { issue, uncertain: issue === t.lost }),
            })
          } else if (result.stage && result.stage !== entry.stage) {
            update({ pending: current.pending.map((item) => (item === entry ? { ...entry, stage: result.stage! } : item)) })
          }
        }
        const remaining = store.getSnapshot().pending
        if (finished || remaining.some((item) => item.stage !== 'unseen') || next.state === 'working') {
          timer = window.setTimeout(
            read,
            finished ? 0 : remaining.some(waitingForHost) ? 650 : remaining.length ? 1100 : 1600,
          )
        }
      } catch (e) {
        if (live) fail((e as Error).message)
      }
    }
    const resume = () => {
      if (!document.hidden) reload()
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    void read()
    return () => {
      live = false
      clearTimeout(timer)
      controller.abort()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
    }
  }, [root, id, agent, directory, workspace, store, update, revision, draft.changed, queued])

  async function submit(steer: boolean, suffix: string,refs:WorkspaceReference[]) {
    const { text: body, sending, uncertain } = store.getSnapshot()
    const text = body + suffix
    if (!page || page.reconnect || sending || uncertain || failure || !body.trim() || text.length > 16000) return
    update({ sending: true, issue: '', referenced: refs.length > 0 })
    try {
      const result = await request<OriginalSubmission>('originalSend', { ...destination, text: body, steer, refs })
      if ('refused' in result) {
        update({ sending: false, issue: t.refused })
        return
      }
      const { pending, changed } = store.getSnapshot()
      const item = {
        ticket: result.ticket, binding: result.binding, text, ...result.position,
        ...(result.checking && { checking: true as const }), ...(steer && { steer: true as const }),
        stage: result.queued ? 'queued' : 'submitted',
        ...(suffix && { bodyLength: body.length }),
      }
      if(refs.length)queued.set(result.ticket,refs)
      update({ text: '', sending: false, referenced:false, pending: [...pending, item], changed: changed + 1 })
      return true
    } catch (e) {
      update({
        sending: false,
        uncertain: true, issue: (e as Error).message || t.verify,
      })
      reload()
    }
  }
  function canRecover(item:Pending){
    const {text,sending,referenced,uncertain}=store.getSnapshot()
    return !sending && !uncertain && !hasFiles && !referenced && !(item.bodyLength&&text.trim())
  }
  function recover(item: Pending) {
    const { returned, text } = store.getSnapshot()
    if (!canRecover(item) || !returned.includes(item)) return
    const refs=queued.get(item.ticket)
    queued.delete(item.ticket)
    update({
      referenced:store.getSnapshot().referenced||!!item.bodyLength,
      text: [text, authored(item)].filter(Boolean).join('\n\n'),
      returned: returned.filter((entry) => entry !== item),
    })
    return refs
  }
  return {
    page,
    draft,
    submit,
    reload,
    failure,
    recover,canRecover,
    acknowledge: (item: Pending) => {
      if (item.stage === 'unseen') update({ pending: settle(store.getSnapshot().pending, item, 'checked') })
    },
    reason: (item: Pending) => describe(item.stage),
    edit: (text: string) => update({ text,...(!text&&{referenced:false}) }),
    textOnly:()=>update({referenced:false}),
    dismiss: () => update({ issue: '', uncertain: false }),
  }
}
