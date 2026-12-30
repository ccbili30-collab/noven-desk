/** One serialized layout writer per project address. Drafts stay with the workspace. */
import { writePlacement, type LayoutWrite as Write, type Placement } from './placement-receipt.ts'
import { layoutStorageKey } from 'noven-ledger/workspace-model'
import { draftBackup, type DraftChoices } from '../ui/cold-store.ts'
import type { ListedLayout } from '../workspace-api.ts'
import { applyBoardEdit, setStickerFace, type DeskTile, layoutOwnerKey, layoutRecord, LayoutConflict, mergeLayouts, relocateLayout, scopeValue, type LayoutData } from 'noven-ledger/workspace-board'

export type { Placement }
export class PlacementWriteFailed extends Error {
  constructor(readonly conflict = false) { super() }
}
type State = {
  status: 'loading' | 'ready' | 'unreadable' | 'unsaved' | 'conflict'
  data: LayoutData
  saved?: LayoutData
  more?: DraftChoices
  windowOnly?: true
  retrying?: true
}
type Observed = Readonly<Record<string, string>>
type BoardEdit = { before: unknown; after: unknown }
type DropRecovery = { scope: string; expected: unknown; moved: LayoutData }
interface Backup {
  root?: string; first?: LayoutData; data: LayoutData; base: string | null
  observed?: Observed; drop?: DropRecovery
}
const namespace = 'layout-draft'
const roomKey = (id: string, root?: string) => JSON.stringify([id, root])
const pending = new Map<string, RoomDraft>()
// Work can outlive the mounted canvas. Reopening the same project joins its existing write queue.
const working = new Map<string, RoomDraft>()
const accessListeners = new Set<() => void>()

export function projectLayoutId(root: string, workspaceId?: string) {
  return JSON.stringify(workspaceId ? ['workspace', workspaceId] : [root])
}

/** File-tree menus read the same project draft even when the board is temporarily unmounted. */
export const layoutAccess = {
  locked(root: string | undefined, workspaceId?: string) {
    return !!root && pending.get(roomKey(projectLayoutId(root, workspaceId), root))?.state.saved !== undefined
  },
  subscribe(listener: () => void) {
    accessListeners.add(listener)
    return () => { accessListeners.delete(listener) }
  },
}

// The project owns the draft and write order. Each visit supplies its own checked
// connection. Reopening must never redirect an earlier conversation's queued work.
class RoomDraft {
  raw: string | null = null
  latest: LayoutData = {}
  state: State = { data: {}, status: 'loading' }
  readonly listeners = new Set<() => void>()
  readonly holders = new Set<symbol>()
  readonly draftFailures = new WeakSet<Error>()
  dirty = false
  private backedUp = true
  observed: Observed | undefined
  first: LayoutData = {}
  private tail = Promise.resolve()
  checkedAt = -1
  private recovery: Promise<void> | undefined
  restored = false
  recoveredDrop: DropRecovery | undefined
  readonly id: string
  readonly copies

  constructor(id: string, readonly root?: string, previous?: string | readonly string[]) {
    this.id = roomKey(id, root)
    this.copies = draftBackup<Backup>(namespace, id, previous)
  }

  publish(status: State['status'], data = this.state.data) {
    // A pending draft must remain downloadable without dressing a namesake on the live desk.
    const saved = status === 'conflict' || status === 'unsaved' ? this.latest : undefined
    const windowOnly = saved && !this.backedUp ? true : undefined
    const retrying = this.recovery && status !== 'ready' ? true : undefined
    if (this.state.retrying === retrying && this.state.windowOnly === windowOnly &&
      this.state.status === status && this.state.data === data && this.state.saved === saved &&
      this.state.more === this.copies.more) return
    const accessChanged = !!saved !== !!this.state.saved
    this.state = saved ? { data, saved, status } : { data, status }
    if (retrying) this.state.retrying = true
    if (windowOnly) this.state.windowOnly = true
    if (this.copies.more) this.state.more = this.copies.more
    for (const fn of this.listeners) fn()
    if (accessChanged) for (const fn of accessListeners) fn()
  }

  enqueue(task: () => Promise<void>, operation: 'sync' | 'prepare' | 'listing' = 'sync') {
    const work = this.tail.then(async () => {
      try { await task() }
      finally { if (operation !== 'listing') this.checkedAt = performance.now() }
    })
    this.tail = work.catch(error => {
      // An image upload or a no-longer-present shortcut can fail without invalidating the last good layout.
      if (operation === 'prepare') return
      // Only this failure belongs to the layout notice. Concurrent document
      // and file operations still need their own error handling.
      if (this.dirty && error instanceof Error) this.draftFailures.add(error)
      this.publish(error instanceof LayoutConflict ? 'conflict' : this.dirty ? 'unsaved' : 'unreadable')
    })
    return work
  }

  retryOnce(task: () => Promise<void>) {
    if (this.recovery) return this.recovery
    this.recovery = this.enqueue(task).finally(() => {
      this.recovery = undefined
      this.publish(this.state.status)
    })
    this.publish(this.state.status)
    return this.recovery
  }

  // A restored draft and a new edit both own the same project queue, even
  // when no additional backup is necessary before switching projects.
  private retainDraft() {
    this.dirty = true
    pending.set(this.id, this)
  }

  copy(data: LayoutData, first: LayoutData, observed?: Observed, drop?: DropRecovery) {
    return this.copies.save({
      data, base: this.raw, ...(this.root && { root: this.root }), ...(observed && { observed }),
      ...(Object.keys(first).length > 0 && { first }), ...(drop && { drop }),
    })
  }

  backup() {
    if (this.dirty) {
      this.backedUp = false
      const saved = this.copy(this.state.data, this.first, this.observed)
      void saved.then(ok => {
        if (ok && saved === this.copies.saved) {
          this.backedUp = true
          this.publish(this.state.status)
        }
      })
    } else {
      this.backedUp = true
      this.observed = undefined
      this.first = {}
      if (pending.get(this.id) === this) pending.delete(this.id)
      this.copies.clear()
    }
  }

  async restore() {
    const backup = await this.copies.load()
    if (!backup || (backup.base !== null && typeof backup.base !== 'string')) return false
    const relocate = (data: LayoutData) => backup.root && this.root && backup.root !== this.root
      ? relocateLayout(data, backup.root, this.root).store : data
    const draft = relocate(layoutRecord(backup.data))
    this.raw = backup.base === null ? null : JSON.stringify(relocate(parse(backup.base)))
    this.observed = backup.observed
    this.recoveredDrop = this.root === backup.root ? backup.drop : undefined
    this.first = this.root === backup.root ? layoutRecord(backup.first) : {}
    this.retainDraft()
    this.publish('loading', draft)
    return true
  }

  stage(data: LayoutData, observed?: Observed) {
    if (data === this.state.data) return
    // Keep the first observation through queued edits, retries and crash recovery.
    if (observed) this.observed = { ...observed, ...this.observed }
    this.retainDraft()
    this.publish('ready', data)
    this.backup()
  }
}

function parse(raw: string | null): LayoutData {
  return raw === null ? {} : layoutRecord(JSON.parse(raw))
}

/**
 * [设计意图] 离开桌面也要完成刚才的保存。每个动作立即交给原项目队列并暂存完整草稿。
 * 提交过程中继续输入，回执只推进已提交版本。重读与写入排队，共用三方比较。
 * 一个项目只续接草稿和排队顺序。已发出的读写保留原会话，新会话自己读和重试。
 * 另一端也改了同一处时保留草稿并停止自动提交。无法核实新旧版本时不覆盖任何一边。
 */
export class LayoutSession {
  private readonly room: RoomDraft

  constructor(
    id: string,
    private readonly read: () => Promise<string | undefined>,
    private readonly write: Write,
    previous?: string | readonly string[],
    root?: string,
    resume = false,
  ) {
    const key = roomKey(id, root)
    const room = resume ? pending.get(key) ?? working.get(key) : undefined
    this.room = room ?? new RoomDraft(id, root, previous)
  }

  /** Keep the same queue across remounts until the last conversation releases its own place. */
  retain() {
    const room = this.room
    const holder = Symbol()
    room.holders.add(holder)
    working.set(room.id, room)
    return () => {
      if (room.holders.delete(holder) && !room.holders.size && working.get(room.id) === room)
        working.delete(room.id)
    }
  }

  get = () => this.room.state
  /** Whether the project already presents this exact failure with retry and download actions. */
  reports = (error: unknown) => error instanceof Error && this.room.draftFailures.has(error)
  subscribe = (notify: () => void) => {
    this.room.listeners.add(notify)
    return () => { this.room.listeners.delete(notify) }
  }

  private async readCurrent(listed?: ListedLayout) {
    const raw = listed ? listed.content : await this.read() ?? null
    const { status, retrying } = this.room.state
    const changed = raw !== this.room.raw
    if (!changed && status === 'ready') return
    const remote = parse(raw)
    this.room.latest = remote
    // A reload can interrupt both receipts. Resume the author's move on the new
    // seats only if that entire board was actually saved. Other edits still merge normally.
    const drop = this.room.recoveredDrop
    const confirmed = drop && typeof drop.scope === 'string' && drop.scope.startsWith('noven.sp3:') &&
      Object.hasOwn(remote, drop.scope) && JSON.stringify(remote[drop.scope]) === JSON.stringify(drop.expected)
    const merged = confirmed
      ? { ...remote, [drop.scope]: layoutRecord(drop.moved) }
      : this.room.dirty ? mergeLayouts(parse(this.room.raw), this.room.state.data, remote, this.room.first) : remote
    this.room.recoveredDrop = undefined
    if (confirmed) this.room.first = {}
    this.room.raw = raw
    // A read can update the base without committing the draft, including after a conflict.
    const pending = this.room.dirty && status !== 'ready'
    this.room.publish(pending ? (status === 'conflict' ? 'conflict' : 'unsaved') : 'ready', merged)
    if (this.room.dirty && changed && (!pending || retrying)) this.room.backup()
  }

  /** Read without writing. A recoverable unacknowledged draft remains visible until a user action. */
  reload = (listed?: ListedLayout) => this.room.enqueue(async () => {
    if (!this.room.restored) {
      await this.room.restore()
      this.room.restored = true
    }
    // A listing requested before a write, recovery or explicit reload cannot undo it.
    // Recovered drafts always merge against a complete, independent disk read.
    if (listed && listed.started > this.room.checkedAt && !this.room.dirty) {
      await this.readCurrent(listed)
      this.room.checkedAt = listed.started
    } else {
      await this.readCurrent()
      this.room.checkedAt = performance.now()
    }
  }, 'listing')

  /** Review another local arrangement without sending either draft to disk. */
  next = () => this.room.enqueue(async () => {
    if (!this.room.copies.more || (this.room.dirty && this.room.state.status === 'ready')) return
    if (!await this.room.copies.saved) return
    if (await this.room.restore()) await this.readCurrent()
    else this.room.publish(this.room.state.status)
  })

  /** @returns A promise covering every edit made before this call, including any concurrent reload. */
  flush = () => this.room.enqueue(async () => {
    if (this.room.state.status !== 'ready') throw this.room.state.status === 'conflict' ? new LayoutConflict() : new Error('Layout is not ready')
    await this.writeDraft()
  })

  private async writeDraft() {
    if (!this.room.dirty) return
    for (let tries = 0; tries < 3; tries++) {
      const submitted = this.room.state.data
      const content = JSON.stringify(submitted)
      const body = this.room.observed ? JSON.stringify({ ...submitted, [layoutOwnerKey]: this.room.observed }) : content
      const status = await this.write(body, this.room.raw)
      if (status === 'conflict') {
        const previous = this.room.raw
        await this.readCurrent()
        // A replaced original has no new layout to merge. Do not silently
        // retry against the replacement or repeat the exact same request.
        if (this.room.raw === previous) throw new LayoutConflict()
        continue
      }
      if (status !== 'ok') throw new Error('Layout write failed')
      this.room.latest = submitted
      this.room.raw = content
      this.room.dirty = this.room.state.data !== submitted
      this.room.backup()
      if (!this.room.dirty) this.room.publish('ready')
      return
    }
    throw new LayoutConflict()
  }

  /** @returns A conditional write for a single owned field. */
  change(key: string, value: unknown, observed?: Observed) {
    if (this.room.state.status !== 'ready') return Promise.reject(new Error('Layout is not ready'))
    key = layoutStorageKey(this.room.state.data, key)
    if (this.room.state.data[key] === value) return this.flush()
    this.room.stage({ ...this.room.state.data, [key]: value }, observed)
    return this.flush()
  }

  /**
   * Assistant gestures are provisional until the file writer accepts the active
   * request. A cancelled gesture must never become an automatic recovery draft.
   * Human edits keep their ordinary draft, merge and retry path.
   */
  place(placement: Placement, edit: (data: LayoutData) => LayoutData, observed?: Observed) {
    return this.room.enqueue(async () => {
      placement.signal.throwIfAborted()
      if (this.room.state.status !== 'ready' || this.room.dirty) throw new LayoutConflict()
      const before = this.room.state.data
      const next = edit(before)
      const content = JSON.stringify(next)
      const body = observed ? JSON.stringify({ ...next, [layoutOwnerKey]: observed }) : content
      const status = await writePlacement(placement, () => this.write(body, this.room.raw, placement))
      if (status !== 'ok') {
        if (status === 'conflict') await this.readCurrent()
        throw new PlacementWriteFailed(status === 'conflict')
      }
      if (this.room.state.data !== before) {
        await this.readCurrent()
        return
      }
      this.room.raw = content
      this.room.latest = next
      this.room.publish('ready', next)
    }, 'prepare')
  }

  /** Move or remove a sticker only after any artwork ordered before it has landed. */
  update(edit: (data: LayoutData) => LayoutData, observed: Observed | undefined) {
    return this.room.enqueue(async () => {
      if (this.room.state.status !== 'ready') throw new Error('Layout is not ready')
      this.room.stage(edit(this.room.state.data), observed)
    }, 'prepare').then(this.flush)
  }

  private boardEdit(key: string, before: unknown, after: unknown, fallback?: unknown) {
    const scope = layoutStorageKey(this.room.state.data, key)
    const positions = { ...this.room.first }
    const value = applyBoardEdit(this.room.state.data[scope] ?? fallback, before, after, { scope, positions })
    return { scope, positions, value }
  }

  /**
   * [设计意图] 人手已经松开而写入结果仍在路上。只把作者在原桌上的动作暂存到
   * 现有排版草稿，不提交助手试排。正常保存一旦接手，就不能再清掉较新的草稿。
   */
  protectDrop(key: string, planned: LayoutData, observed?: Observed) {
    let held: Promise<boolean> | undefined
    return (drop?: BoardEdit, landed?: BoardEdit) => {
      if (!drop) {
        if (held && !this.room.dirty && held === this.room.copies.saved) this.room.copies.clear()
        held = undefined
        return
      }
      if (this.room.dirty || this.room.state.status !== 'ready') return
      const { scope, positions, value } = this.boardEdit(key, drop.before, drop.after)
      const expected = planned[scope]
      const recovery = landed && expected !== this.room.state.data[scope]
        ? { scope, expected, moved: applyBoardEdit(expected, landed.before, landed.after) }
        : undefined
      held = this.room.copy({ ...this.room.state.data, [scope]: value }, positions, observed, recovery)
    }
  }

  /** @returns The write for this visible frame's completed interaction. */
  async edit(key: string, before: unknown, after: unknown, fallback?: unknown, observed?: Observed) {
    if (this.room.state.status !== 'ready') throw new Error('Layout is not ready')
    const { scope, positions, value } = this.boardEdit(key, before, after, fallback)
    this.room.first = positions
    await this.change(scope, value, observed)
  }

  /** Keep uploads and edits in the same queue as moves and changes to the original. */
  editFace(item: DeskTile, field: 'label' | 'cover' | 'illustration', value: string, store: (image: string) => Promise<string | null>, observed?: Observed) {
    return this.room.enqueue(async () => {
      if (this.room.state.status !== 'ready') throw new Error('Layout is not ready')
      const text = field === 'cover' && value.startsWith('data:image/') ? await store(value) : value
      if (text === null) throw new Error('Media upload failed')
      const current = this.room.state.data
      this.room.stage(field === 'illustration' ? setStickerFace(current, item, field, undefined)
        : setStickerFace(current, item, field, text), observed)
    }, 'prepare').then(this.flush)
  }

  /** Queue the upload itself, so an earlier slow upload cannot overwrite a later removal or move. */
  editMedia(key: string, before: unknown, after: unknown, store: (value: string) => Promise<string | null>, observed?: Observed) {
    return this.room.enqueue(async () => {
      if (this.room.state.status !== 'ready') throw new Error('Layout is not ready')
      const from = layoutRecord(before)
      const to = layoutRecord(after)
      const changes = new Map<string, string | undefined>()
      for (const field of new Set([...Object.keys(from), ...Object.keys(to)])) {
        const value = to[field]
        if (value === from[field]) continue
        if (value === undefined) changes.set(field, undefined)
        else if (typeof value === 'string') {
          const media = value.startsWith('data:image/') ? await store(value) : value
          if (!media) throw new Error('Media upload failed')
          changes.set(field, media)
        }
      }
      if (!changes.size) return
      const prefix = 'noven.sp3.media:'
      const existing = scopeValue(this.room.state.data, prefix, key.slice(prefix.length))
      const map = new Map(Object.entries(layoutRecord(existing)))
      for (const [field, value] of changes) {
        if (value === undefined) map.delete(field)
        else map.set(field, value)
      }
      this.room.stage({ ...this.room.state.data, [layoutStorageKey(this.room.state.data, key)]: Object.fromEntries(map) }, observed)
    }, 'prepare').then(this.flush)
  }

  /**
   * [设计意图] 重试期间保留提醒和副本，直到位置真正保存。重读、合并和写入共用一次排队。
   * 暂停摆放以免新动作落在未确认的位置上。读到旧排版不能解除保护，只有写入回执可以。
   * 若只因读取失败而没有草稿，读通即可恢复，不补写空排版。
   */
  retry = () => this.room.retryOnce(async () => {
    await this.readCurrent()
    await this.writeDraft()
  })

  /** Never discard an edit made while the author was reviewing a different version. */
  useDisk = (confirmed: State) => this.room.enqueue(async () => {
    if(this.room.state!==confirmed||!this.room.dirty)return
    const raw = await this.read() ?? null
    const data = parse(raw)
    if(this.room.state!==confirmed)return
    this.room.raw = raw
    this.room.latest = data
    this.room.dirty = false
    this.room.backup()
    this.room.publish('ready', data)
  })
}

/**
 * @param id Stable project identity.
 * @param previous Earlier recovery keys for this project in the opening conversation.
 * @param root Current address of this project. Pending writes remain bound to their original address.
 * @param read Read the original project's layout.
 * @param write Submit against that same project only.
 * @returns This visit’s own reader and writer, sharing any pending project draft.
 */
export function openLayoutSession(id: string, read: () => Promise<string | undefined>, write: Write, previous?: string | readonly string[], root?: string) {
  return new LayoutSession(id, read, write, previous, root, true)
}
