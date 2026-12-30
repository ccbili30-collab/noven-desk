import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createSnapshotStore } from 'noven-store'
import { saved, stash } from './memory.ts'

/** [设计意图] 只在发送尚未确认时保留同一个信箱。换项目或关闭面板后，请求仍属于
 * 发起它的原地址。恢复草稿时只读文字和收据，写入授权、现场引用和重发动作一律不恢复。 */
export interface Draft {
  text: string
  sending: boolean
  uncertain: boolean
  issue: string
  notSaved: boolean
  referenced: boolean
}

export const emptyDraft: Draft = { text: '', sending: false, uncertain: false, issue: '', notSaved: false, referenced: false }

export function outboxes<T extends Draft>(
  restore: (value: Record<string, unknown>) => T,
  encode: (value: T) => object | undefined,
) {
  const waiting = new Map<string, ReturnType<typeof create>>()
  function create(key: string) {
    const raw = saved(key)
    function initial() {
      if (!raw) return restore({})
      try {
        return restore(JSON.parse(raw))
      } catch {
        return restore({ uncertain: true })
      }
    }
    const store = createSnapshotStore<T>(initial())
    function update(fields: Partial<T>) {
      const next = { ...store.getSnapshot(), ...fields }
      const value = encode(next)
      next.notSaved = !stash(key, value ? JSON.stringify(value) : '')
      if (next.sending) waiting.set(key, box)
      else if (waiting.get(key) === box) waiting.delete(key)
      store.set(next)
    }
    const box = { store, update }
    return box
  }
  return function useBox(key: string) {
    const [box] = useState(() => waiting.get(key) ?? create(key))
    const draft = useSyncExternalStore(box.store.subscribe, box.store.getSnapshot)
    return { draft, ...box }
  }
}

interface LocalDraft extends Draft {
  provider: string
  draftId: string
}

export const useLocalDraft = outboxes<LocalDraft>(
  (value) => ({
    ...emptyDraft,
    text: typeof value.text === 'string' ? value.text : '',
    uncertain: !!value.uncertain,
    referenced: value.referenced===true,
    provider: typeof value.provider === 'string' ? value.provider : '',
    draftId: typeof value.draftId === 'string' ? value.draftId : '',
  }),
  ({ text, provider, draftId, sending, uncertain, referenced }) =>
    text || provider || sending || uncertain ? { text, provider, draftId, uncertain: sending || uncertain, ...(referenced && {referenced}) } : undefined,
)

/** Keep only a reminder alongside the text. A new window never recovers a live
 * address or treats an empty list during mount as the author's removal. */
export function useAttachmentReminder<T extends Draft>(draft:T,hasFiles:boolean, update:(fields:Partial<Draft>)=>void){
  const hadFiles=useRef(hasFiles)
  useLayoutEffect(()=>{
    const removed=hadFiles.current&&!hasFiles
    hadFiles.current=hasFiles
    if(draft.sending || !draft.text || hasFiles===draft.referenced) return
    if(hasFiles||removed)update({referenced:hasFiles})
  },[hasFiles,draft.sending,draft.text,draft.referenced,update])
}
