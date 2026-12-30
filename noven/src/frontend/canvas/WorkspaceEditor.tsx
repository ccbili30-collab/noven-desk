/** Recoverable editing for ordinary text, configuration and Markdown files. */
import { CardAuthor } from './CardAuthor.tsx'
import { CardBar, CardHost } from './CardHost.ts'
import { createPortal } from 'react-dom'
import { useContext, useLayoutEffect, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { fmt } from '../locales.ts'
import { CodeArea } from '../ui/CodeArea.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import { Button,glyph } from '../ui/primitives.tsx'
import { downloadBlob } from '../ui/download.ts'
import { askConfirm } from '../ui/interact.tsx'
import { DraftButton } from '../ui/DraftButton.tsx'
import { documentDraft, fileDraftKey } from './document-draft.ts'
import { useDocumentEdits } from './useDocumentEdits.ts'
import { editorText } from './document-text.ts'
import type { WorkspaceFileViewerProps } from './FilePreview.tsx'

const BlockNoteDocEditor = lazy(() =>
  import('../doc-editor.tsx').then(m => ({ default: m.BlockNoteDocEditor })),
)

/**
 * [设计意图] 关页、切预览和保存失败都保留输入。文件草稿按项目内原件标识存放，搬家不换稿。
 * 文件由用户另存或保存成功后才清理。旧请求只能确认它自己的那一份，不能清掉后来输入。
 * 存储被禁用时保留本窗口的未确认内容，不能改拿当前磁盘文本冒充旧草稿的基线。
 * @param props Exact file identity and persistence callbacks.
 * @returns The active editor.
 */
export function WorkspaceEditor(props: WorkspaceFileViewerProps & { markdown?: boolean; card?: boolean }) {
  const key = JSON.stringify([props.projectRoot || props.owner, props.path])
  return <Editor key={key} {...props} draftKey={key} />
}

function Editor({ projectRoot, path, startWriting, sourceAt, manualSource, onSourceMode, owner, fileId: selected, doc, unavailable, nameTaken, t, onSave, saveCopy, settings, markdown, card, draftKey: key }: WorkspaceFileViewerProps & { markdown?: boolean; card?: boolean; draftKey: string }) {
  const host = useContext(CardHost)
  const bar = useContext(CardBar)
  const fileId = selected ?? doc?.fileId
  const id = fileId ? fileDraftKey(fileId) : key
  const previous = fileId
    ? [projectRoot, ...(typeof owner === 'string' ? [owner] : [])].map(owner => JSON.stringify(['document', owner, fileId]))
    : JSON.stringify([projectRoot, path])
  const [store, bind] = useState(() => documentDraft(id, previous))
  useLayoutEffect(() => {
    if (host?.directoryId && fileId && store.key === fileDraftKey(fileId)) store.locate(host.directoryId, path)
  }, [store, host?.directoryId, fileId, path])
  const { ready, draft, saving, copied, more, windowOnly } = useSyncExternalStore(store.subscribe, store.get)
  const [notice, setNotice] = useState<string>()
  const begin = useRef(!!startWriting)
  // A new jump starts at its source line. Reattaching the editor after lazy loading
  // must keep the author's choice on this visit.
  const [view, chooseView] = useState<{ visit: string | undefined; source: boolean }>()
  const source = view && view.visit === sourceAt?.id ? view.source : !!sourceAt || !!manualSource
  const [initial, setInitial] = useState(doc?.content)
  useEffect(() => {
    if (doc?.state === 'ready') setInitial(doc.content ?? '')
  }, [doc])
  const disk = doc?.state === 'ready' ? doc.content ?? '' : initial
  const raw = draft?.text ?? disk
  const text = useMemo(() => raw === undefined ? undefined : editorText(raw), [raw])
  const replaced = doc?.state === 'ready' && store.key !== id
  if (replaced && !draft && !saving) bind(documentDraft(id, previous))
  // A session change can briefly expose only a path. A draft may be copied then,
  // but cannot replace any original until the selection and the read agree.
  const verified = !unavailable && !replaced && doc?.state === 'ready' && doc.fileId === fileId ? fileId : undefined
  const conflict = draft && (!verified || draft.failure === 'conflict' || (disk !== undefined && disk !== draft.base))
  // A committed write may have lost its response. Reconcile only the exact
  // original, never a fallback path, a replacement or the result of Save As.
  const received = ready && !saving && verified && draft?.submitted && draft.text === doc?.content ? doc?.content : undefined
  useEffect(() => {
    if (received !== undefined) store.confirmOriginal(received)
  }, [received, store])
  const [input, setInput] = useState<{ id: string; value: string }>()
  const [composing, setComposing] = useState(false)
  // File import can finish during a close request, before React has rendered the new input.
  const lastEdit = useRef<string | undefined>(undefined)
  const automatic = useRef(false)
  automatic.current = !!settings?.autoSave
  const blocked = useRef(false)
  blocked.current = !!conflict || composing || !verified
  if (!automatic.current || !draft) lastEdit.current = undefined
  const stage = (body: string) => {
    const value = editorText(body)
    lastEdit.current = automatic.current ? value : undefined
    setInput(settings?.autoSave ? { id, value } : undefined)
    setNotice(undefined)
    store.stage(body, disk)
  }
  const edits = useDocumentEdits({ id: store.key, copy: copied, raw, markdown: !!markdown, source, composing, stage })
  const commit = async (value: string, copy = false) => {
    if (composing || (!copy && (!verified || conflict || store.get().draft?.failure === 'conflict'))) return false
    let created: string | undefined
    const saved = await store.commit(value, copy, async (body, base) => {
      if (copy) {
        created = await saveCopy?.write(body)
        return created ? 'ok' : 'error'
      }
      return verified ? onSave(body, base, verified) : 'conflict'
    })
    if (saved && card && !copy && verified) host?.refresh(verified)
    if (saved && !store.get().draft) {
      setNotice(created ? fmt(t, 'spatial.focus.copied', { path: created }) : t('spatial.focus.saved'))
    }
    return saved
  }
  // Recovering a draft, re-enabling the setting or merely mounting the preview is not an edit.
  const save = useRef(commit)
  save.current = commit
  useEffect(() => {
    if (!settings?.autoSave || conflict || draft?.failure || !draft) {
      if (!saving) setInput(undefined)
      return
    }
    if (!input || input.id !== store.key || saving || composing || doc?.state !== 'ready' || input.value !== text) return
    const timer = window.setTimeout(() => { void save.current(input.value) }, 800)
    return () => window.clearTimeout(timer)
  }, [settings?.autoSave, input, store, draft, text, saving, composing, conflict, doc?.state])
  useLayoutEffect(() => {
    if (!host) return
    // [设计意图] 关页、换稿和换项目都等刚才那次输入真正写完。仅在本次主动
    // 编辑且开启自动保存时写回，陈旧草稿和冲突稿不能趁关页覆盖磁盘。
    const flush = async (intent?: 'preview') => {
      while (host.importing.size) await Promise.all(host.importing)
      const waiting = store.get().saving
      await store.whenIdle()
      if (host.pendingEditor.current !== flush) return false
      const pending = store.get().draft
      if (!pending) return true
      if (pending.failure && waiting) return false
      const fresh = automatic.current && lastEdit.current === editorText(pending.text)
      if (fresh && !pending.failure && !blocked.current) {
        return await save.current(editorText(pending.text)) && !store.get().draft
      }
      if (intent === 'preview') {
        const original = blocked.current || pending.failure === 'conflict'
        if (original && !await store.backedUp()) return false
        if (host.pendingEditor.current !== flush || store.get().draft !== pending) return false
        const accepted = await askConfirm({
          title:path, cancel:t('ui.cancel'),
          body:t(original ? 'spatial.focus.savedOnly' : 'spatial.focus.previewNeedsSave'),
          confirm:t(original ? 'spatial.focus.previewOriginal' : 'spatial.focus.savePreview')
        })
        if (!accepted || host.pendingEditor.current !== flush || store.get().draft !== pending) return false
        return original || await save.current(editorText(pending.text)) && !store.get().draft
      }
      if (await store.backedUp()) return true
      if (store.get().draft !== pending || host.pendingEditor.current !== flush) return false
      const leave = await askConfirm({
        title: path, body: t('spatial.focus.windowOnly'), confirm: t('spatial.focus.leave'), cancel: t('ui.cancel'),
      })
      return leave && store.get().draft === pending
    }
    host.pendingEditor.current = flush
    return () => { if (host.pendingEditor.current === flush) host.pendingEditor.current = null }
  }, [host, store, path, t])
  // On first open the draft can arrive before the file. Do not offer an editor
  // whose first save shortcut would be silently ignored while checking ownership.
  if (!ready || received !== undefined || (initial === undefined && !unavailable && (!doc || doc.state === 'loading'))) {
    return <div className="nv-fp-center" role="status" aria-busy="true">{t('spatial.focus.loading')}</div>
  }
  if (unavailable && !draft) {
    return notice ? <div className="nv-fp-center" role="status">{notice}</div>
      : <div className="nv-fp-center nv-fp-error" role="alert">{t('spatial.focus.sourceLost')}</div>
  }
  if (text === undefined) {
    return <div className="nv-fp-center nv-fp-error"><span>{t('spatial.focus.loadFailed')}</span><code>{path}</code></div>
  }
  const positionKey=projectRoot&&fileId&&!unavailable&&!sourceAt&&!copied&&settings?.restoreCanvas&&doc?.fileId===fileId?
    JSON.stringify([projectRoot,fileId,markdown&&!source?'page':'source']):undefined
  const warning = windowOnly ? t('spatial.focus.windowOnly') : unavailable ? t(nameTaken ? 'spatial.focus.replacedDraft' : 'spatial.focus.missingDraft') : draft && doc?.state === 'loading' ? t('spatial.focus.loading') : conflict ? t('spatial.focus.conflict') : draft?.failure ? t('spatial.focus.failed') : undefined
  // Keep ordinary modes in the existing title. Recovery actions need their own room
  // so a narrow split never conceals a conflict or displaces the close button.
  const inTitle = bar && !card && !warning && !more
  const message = warning ?? notice ?? (draft ? t('spatial.focus.draft') : undefined)
  const status = message && (
    <span className={notice && !warning ? 'nv-fp-meta nv-fp-saved' : 'nv-fp-meta'}
      role={warning ? 'alert' : 'status'} title={message}>{message}</span>
  )
  const changed=draft&&!conflict&&<ActionButton action="save" hit={24} disabled={saving||!verified||composing}
    aria-keyshortcuts="Meta+s Control+s" onClick={()=>{void commit(text)}}/>
  const saved=notice===t('spatial.focus.saved')
    ?<span className="nv-fp-saved" role="status" aria-label={notice} title={notice}>{glyph('check')}</span>
    :status
  const state=changed||saved
  const mode = source ? t('spatial.focus.read') : t('spatial.focus.source')
  const actions = (
    <div className="nv-fp-bar-acts">
      {windowOnly && draft && <ActionButton action="downloadDraft" onClick={() => {
        downloadBlob(new Blob([draft.text], { type: 'text/plain;charset=utf-8' }), 'noven-draft-' + Date.now() + '.txt')
      }}/>}
      <DraftButton more={more} label={t('spatial.focus.nextDraft')} disabled={!!windowOnly || saving || composing} onClick={() => {
        setNotice(undefined)
        setInput(undefined)
        void store.next()
      }} />
      {markdown && <ActionButton action={source ? 'preview' : 'source'} caption={mode} label={mode}
        disabled={composing} onClick={() => {
          chooseView({ visit: sourceAt?.id, source: !source })
          if(!sourceAt&&!copied)onSourceMode?.(!source)
        }} />}
      {!inTitle&&changed}
      {draft && (warning || more) && saveCopy && (
        <Button variant="ghost" size="sm" className="nv-fp-btn" disabled={saving||composing} onClick={() => { void commit(text, true) }}>
          {saveCopy.label}
        </Button>
      )}
    </div>
  )
  return (
    <div className="nv-fp-code-wrap" ref={edits.panel} onKeyDownCapture={edits.key}
      onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
      onKeyDown={event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          if (!composing) void commit(text)
        }
      }}>
      {inTitle ? createPortal(actions, bar) : (!card || warning || more) && (
        <div className="nv-fp-bar">
          {status ?? <span className="nv-fp-meta" title={path}>{path}</span>}
          {actions}
        </div>
      )}
      {card ? <CardAuthor t={t} text={text} stage={edits.change} composing={setComposing}
        status={!warning&&!more&&state}
        save={() => {
        const current = store.get()
        if (current.draft && !current.saving) void commit(editorText(current.draft.text))
      }} /> : markdown && !source ? (
        <BlockNoteDocEditor positionKey={positionKey} begin={begin} revision={edits.revision} localHistory={edits.localHistory} status={inTitle && state} t={t} file={{ session: owner, path }} markdown={text} onDraft={edits.change} />
      ) : (
        <CodeArea positionKey={positionKey} label={path} text={text} onDraft={edits.change} lineNumbers={!!sourceAt || !!settings?.lineNumbers} />
      )}
      {inTitle && (!markdown || source) && <div className="nv-doc-readout">{state}</div>}
    </div>
  )
}
