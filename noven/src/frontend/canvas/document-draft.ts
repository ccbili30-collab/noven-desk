/** Shared by bound editors and their in-flight saves across preview changes. */
import { draftBackup, draftWritesReady, retryFailedDrafts, type DraftChoices } from '../ui/cold-store.ts'
import { editorText } from './document-text.ts'

export type TextWriteResult = 'ok' | 'conflict' | 'error' | { readonly savedText: string }
type Writer = (text: string, base: string) => Promise<TextWriteResult>

interface Draft {
  readonly base: string
  readonly text: string
  /** This exact text went to the original. The window may close before receiving the result. */
  readonly submitted?: true
  readonly failure?: 'error' | 'conflict'
}

interface Snapshot {
  readonly ready: boolean
  readonly windowOnly?: true | undefined
  readonly draft?: Draft | undefined
  readonly saving: boolean
  readonly copied: number
  readonly more?: DraftChoices | undefined
}

const namespace = 'document-draft'
const drafts = new Map<string, DocumentDraft>()

function valid(value: Draft | undefined): value is Draft {
  return typeof value?.text === 'string' && typeof value.base === 'string'
}

/**
 * [设计意图] 编辑与保存的生命周期独立于预览。关页即存草稿，重开仍订阅同一次保存。
 * 连续输入只合并本机备份，内存里的输入立即更新。存储受限时至少保留本窗口的原始基线。
 * 回执只能确认已提交的那份内容。另存后必须重新显示原件，不能把副本继续写回原件。
 */
class DocumentDraft {
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private snapshot: Snapshot = { ready: false, saving: false, copied: 0 }
  private readonly backup
  private address?: string
  private editedAt = 0
  private restoring = false
  private pending?: Promise<boolean> | undefined
  private requested?: Writer | undefined
  private accepted?: { before: string; saved: string } | undefined
  constructor(readonly key: string, previous?: string | readonly string[]) {
    this.backup = draftBackup<Draft>(namespace, key, previous)
  }

  /** The address travels with each new backup. Only the file identity selects the original. */
  locate(directoryId: string, path: string) {
    this.address = JSON.stringify([directoryId, path])
  }

  /** A failed backup remains accessible in this window even if the original disappears. */
  volatileAddress() {
    if (this.snapshot.windowOnly && this.snapshot.draft && this.address) {
      return { owner: this.key, address: this.address, when: this.editedAt }
    }
  }

  get = () => this.snapshot

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    drafts.set(this.key, this)
    if (!this.snapshot.ready && !this.restoring) void this.restore()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.flush()
        this.release()
      }
    }
  }

  private async restore() {
    this.restoring = true
    const value = await this.backup.load()
    this.restoring = false
    this.publish({ ready: true, draft: valid(value) ? value : this.snapshot.draft })
  }

  private release() {
    if (!this.listeners.size && !this.snapshot.draft && !this.snapshot.saving && drafts.get(this.key) === this) {
      drafts.delete(this.key)
    }
  }

  private publish(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change, more: this.backup.more }
    if (!this.snapshot.draft) this.snapshot = { ...this.snapshot, windowOnly: undefined }
    for (const listener of this.listeners) listener()
    this.release()
  }

  private cancelFlush() {
    clearTimeout(this.timer)
    this.timer = undefined
    window.removeEventListener('pagehide', this.flush)
  }

  private flush = () => {
    if (this.timer === undefined) return
    this.cancelFlush()
    const draft = this.snapshot.draft
    if (draft) void this.backup.save(draft, this.address).then(saved => {
      if (this.snapshot.draft === draft && !!this.snapshot.windowOnly !== !saved) {
        this.publish({ windowOnly: saved ? undefined : true })
      }
    })
  }

  private replace(draft?: Draft, immediate = false) {
    if (!draft) {
      this.cancelFlush()
      this.backup.clear()
      this.publish({ draft })
      return
    }
    this.editedAt = Date.now()
    this.publish({ draft })
    if (this.timer === undefined) {
      this.timer = setTimeout(this.flush, 180)
      window.addEventListener('pagehide', this.flush)
    }
    if (immediate || !this.listeners.size) this.flush()
  }

  /** @param original Exact, freshly read bytes of this same identified original. */
  confirmOriginal(original: string) {
    if (this.accepted && original !== this.accepted.before) this.accepted = undefined
    const { draft, ready, saving, copied } = this.snapshot
    if (!ready || saving || !draft?.submitted || draft.text !== original) return
    this.backup.clear()
    const another = !!this.backup.more
    this.publish({ draft: undefined, ready: !another, copied: copied + 1 })
    if (another) void this.restore()
  }

  /** Wait on the actual write receipt without spinning or dropping the next keystroke. */
  async whenIdle() {
    if (!this.snapshot.saving) return
    await new Promise<void>(resolve => {
      const stop = this.subscribe(() => {
        if (this.snapshot.saving) return
        stop()
        resolve()
      })
    })
  }

  /** Keep the exact current draft before switching away with auto-save off or unavailable. */
  async backedUp() {
    this.flush()
    const pending = this.snapshot.draft
    const saved = await this.backup.saved
    if (saved && this.snapshot.draft === pending && this.snapshot.windowOnly) this.publish({ windowOnly: undefined })
    return !this.snapshot.draft || (this.snapshot.draft === pending && saved)
  }

  /** Inspect another unsaved version without writing either to the original. */
  async next() {
    if (this.snapshot.saving || !this.snapshot.ready || !this.backup.more) return
    this.flush()
    this.publish({ ready: false })
    if (!await this.backup.saved) {
      this.publish({ ready: true })
      return
    }
    this.publish({ copied: this.snapshot.copied + 1 })
    await this.restore()
  }

  /** Discard a draft only after its owner obtained explicit confirmation. */
  discard() {
    if (!this.snapshot.saving) this.replace()
  }

  /** Keep exact file text so saving, conflict recovery and undo use the same version. */
  stage(text: string, disk?: string) {
    const base = this.snapshot.draft?.base ?? disk
    if (base === undefined) return
    // Editing a conflicted draft does not restore ownership of the changed original.
    const conflict = this.snapshot.draft?.failure === 'conflict'
    this.replace(!this.snapshot.saving && !conflict && base === text
      ? undefined
      : conflict ? { base, text, failure:'conflict' } : { base, text })
  }

  // A chapter may be normalized by the host before its refreshed snapshot arrives.
  original(disk: string): string {
    return this.accepted?.before === disk ? this.accepted.saved : disk
  }

  // A final keystroke and a close may both arrive before the previous receipt.
  // Only new requests continue the queue. A failed write always waits for a person.
  submit(write: Writer): Promise<boolean> {
    this.requested = write
    if (!this.pending) this.pending = Promise.resolve().then(async () => {
      try {
        while (this.requested) {
          const request = this.requested
          this.requested = undefined
          const current = this.snapshot.draft
          if (current && !await this.commit(editorText(current.text), false, request)) return false
        }
        return true
      } finally {
        this.pending = undefined
        this.requested = undefined
      }
    })
    return this.pending
  }

  async commit(value: string, copy: boolean, write: Writer) {
    const current = this.snapshot.draft
    if (!current || editorText(current.text) !== value || this.snapshot.saving) return false
    this.publish({ saving: true })
    if (copy) this.flush()
    else this.replace({ ...current, submitted: true }, true)
    try {
      let status: TextWriteResult
      try { status = await write(current.text, current.base) }
      catch { status = 'error' }
      const latest = this.snapshot.draft
      if (status === 'error' || status === 'conflict') {
        if (latest) this.replace({ ...latest, failure: status }, true)
        return false
      }
      const saved = typeof status === 'object' ? status.savedText : current.text
      if (!copy && typeof status === 'object') {
        this.accepted = { before: this.accepted?.before ?? current.base, saved }
      }
      if (latest?.text === current.text) {
        if (copy) this.publish({ copied: this.snapshot.copied + 1 })
        this.replace()
      } else if (latest && !copy) this.replace({ text: latest.text, base: saved }, true)
      return true
    } finally {
      this.publish({ saving: false })
    }
  }
}

/** @returns Unbacked file locations only. The editor remains the sole owner of their text. */
export function volatileDocuments() {
  return Array.from(drafts.values(), document => document.volatileAddress()).filter(row => !!row)
}

/** Preserve draft bytes without submitting a new edit to the original on close. */
export async function prepareLocalClose(): Promise<boolean> {
  retryFailedDrafts()
  const checked = new Map(Array.from(drafts, ([key, draft]) => [key, draft.get().draft]))
  const results = await Promise.all([...Array.from(drafts.values(), draft => draft.backedUp()), draftWritesReady()])
  if (!results.every(Boolean)) return false
  for (const [key, store] of drafts) {
    const latest = store.get().draft
    if (latest && checked.get(key) !== latest) return false
  }
  return true
}

// The file ID already includes the verified project's scope. An address or a
// conversation must never become a second owner of an in-flight document.
export function fileDraftKey(fileId: string) {
  return JSON.stringify(['document', fileId])
}

/** @param key Project-scoped file identity or exact path on surfaces without an identity. @returns Draft shared while dirty, saving or open. */
export function documentDraft(key: string, previous?: string | readonly string[]) {
  return drafts.get(key) ?? new DocumentDraft(key, previous)
}
