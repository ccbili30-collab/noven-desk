/**
 * Cold layer (设计理念 §14): structured snapshots that survive a full page
 * reload. The warm layer (retain.ts / in-memory sources) resets on reload;
 * this is the on-disk backing that lets the first paint after a refresh show
 * the last session's transcript and card contents instead of an empty view.
 *
 * Storage: IndexedDB (async, generous quota) with a synchronous localStorage
 * bootstrap mirror for values needed before paint. Write-through to both; the
 * bootstrap mirror only holds small keys (sizes are capped per namespace).
 *
 * This is JSON data, never screenshots:
 *  - transcript events are the durable SessionEvent entries
 *  - card snapshots are the card document JSON
 * Each key is namespaced; deleting a session/card/project drops its keys.
 */

import { claimDraft } from './draft-claim.ts'

const DB_NAME = 'noven-cold-v1'
const STORE = 'kv'
/** Bootstrap mirror holds entries at or below this size; larger values are IndexedDB-only. */
const MIRROR_MAX_BYTES = 200 * 1024
/** Hard ceiling per entry — refuse to cache absurd payloads. */
const ENTRY_MAX_BYTES = 8 * 1024 * 1024
/** Maximum tracked keys per namespace (LRU). */
const MAX_KEYS = 200

export type ColdNamespace = 'transcript' | 'card' | 'document-draft' | 'layout-draft' | 'desk' | 'search' | 'work-position'

const MIRROR_PREFIX = 'noven.cold.'

interface MirrorEntry<T> {
  readonly v: 1
  readonly ns: ColdNamespace
  readonly key: string
  readonly at: number
  readonly value: T
}

function entryKey(ns: ColdNamespace, key: string): string {
  return `${ns}:${key}`
}

function mirrorStorageKey(fullKey: string): string {
  return `${MIRROR_PREFIX}${fullKey}`
}

function safeJsonParse<T>(raw: string | null): MirrorEntry<T> | undefined {
  if (raw === null) return undefined
  try {
    const value = JSON.parse(raw) as Partial<MirrorEntry<T>>
    if (value?.v === 1 && typeof value.ns === 'string' && typeof value.key === 'string' && 'value' in value) {
      return value as MirrorEntry<T>
    }
  } catch {
    // Corrupt mirror entry — ignored and overwritten on the next write.
  }
  return undefined
}

let dbPromise: Promise<IDBDatabase> | undefined

function openDb(): Promise<IDBDatabase> | undefined {
  try { if (typeof indexedDB === 'undefined') return undefined } catch { return undefined }
  if (dbPromise === undefined) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
  return dbPromise
}

function idbGet<T>(fullKey: string): Promise<T | undefined> {
  const db = openDb()
  if (db === undefined) return Promise.resolve(undefined)
  return db.then(database => new Promise<T | undefined>((resolve) => {
    const tx = database.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(fullKey)
    request.onsuccess = () => {
      const entry = request.result as MirrorEntry<T> | undefined
      resolve(entry?.value)
    }
    request.onerror = () => resolve(undefined)
  })).catch(() => undefined)
}

function idbSet<T>(fullKey: string, entry: MirrorEntry<T>, previous?: string): Promise<boolean> {
  const db = openDb()
  if (db === undefined) return Promise.resolve(false)
  return db.then(database => new Promise<boolean>(resolve => {
    const tx = database.transaction(STORE, 'readwrite')
    const records = tx.objectStore(STORE)
    records.put(entry, fullKey)
    if (previous !== undefined) records.delete(previous)
    tx.oncomplete = () => resolve(true)
    tx.onabort = tx.onerror = () => resolve(false)
  })).catch(() => false)
}

function idbDelete(fullKey: string): Promise<void> {
  const db = openDb()
  if (db === undefined) return Promise.resolve()
  return db.then(database => new Promise<void>((resolve) => {
    const tx = database.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(fullKey)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })).catch(() => undefined)
}

/** Synchronous bootstrap read — only localStorage-mirrored (small) values. */
export function readColdSync<T>(ns: ColdNamespace, key: string): T | undefined {
  try { return safeJsonParse<T>(localStorage.getItem(mirrorStorageKey(entryKey(ns, key))))?.value }
  catch { return undefined }
}

/** Async read: bootstrap mirror first, then IndexedDB. */
export async function readCold<T>(ns: ColdNamespace, key: string): Promise<T | undefined> {
  const mirrored = readColdSync<T>(ns, key)
  if (mirrored !== undefined) return mirrored
  return idbGet<T>(entryKey(ns, key))
}

/**
 * Persist one value (write-through: IndexedDB always, localStorage when small).
 * Oversized snapshots invalidate both copies. Otherwise reopening a large work
 * can resurrect an older, smaller version. Unsaved drafts are never evicted.
 */
export function writeCold<T>(ns: ColdNamespace, key: string, value: T): void {
  persistCold(ns, key, value)
}

function persistCold<T>(ns: ColdNamespace, key: string, value: T, replaces?: string) {
  let serialized: string
  try { serialized = JSON.stringify(value) } catch { return }
  if (!ns.endsWith('-draft') && serialized.length > ENTRY_MAX_BYTES) {
    forgetCold(ns, key)
    return
  }
  const entry: MirrorEntry<T> = { v: 1, ns, key, at: Date.now(), value }
  const previous = replaces === undefined ? undefined : entryKey(ns, replaces)
  const forgetPrevious = () => {
    if (previous !== undefined) try { localStorage.removeItem(mirrorStorageKey(previous)) } catch { /* optional mirror */ }
  }
  const stored = idbSet(entryKey(ns, key), entry, previous)
  let mirrored = false
  const mirror = mirrorStorageKey(entryKey(ns, key))
  try {
    if (replaces === undefined) localStorage.removeItem(mirror)
    if (serialized.length <= MIRROR_MAX_BYTES) {
      localStorage.setItem(mirror, JSON.stringify(entry))
      mirrored = true
      forgetPrevious()
    }
  } catch { /* The database remains authoritative if the mirror quota is exhausted. */ }
  // Unacknowledged drafts are removed by a successful save, never by cache eviction.
  if (!ns.endsWith('-draft')) touchIndex(ns, key)
  return stored.then(ok => {
    if (ok && !mirrored) forgetPrevious()
    if (!ok && mirrored && previous !== undefined) void idbDelete(previous)
    return ok || mirrored
  })
}

/** Forget one key from both layers. */
export function forgetCold(ns: ColdNamespace, key: string): void {
  void removeCold(ns, key)
}

function removeCold(ns: ColdNamespace, key: string) {
  const removed = idbDelete(entryKey(ns, key))
  try { localStorage.removeItem(mirrorStorageKey(entryKey(ns, key))) } catch { /* Storage may be disabled. */ }
  if (!ns.endsWith('-draft')) pruneIndex(ns, index => index.filter(item => item !== key))
  return removed
}

/** Forget every key in a namespace that passes the predicate (e.g. a whole project prefix). */
export function forgetColdWhere(ns: ColdNamespace, predicate: (key: string) => boolean): void {
  for (const key of indexOf(ns)) {
    if (predicate(key)) forgetCold(ns, key)
  }
}

// ── tiny LRU index, kept in localStorage so prunes survive reloads ─────────

function indexStorageKey(ns: ColdNamespace): string {
  return `${MIRROR_PREFIX}index:${ns}`
}

function indexOf(ns: ColdNamespace): string[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const value: unknown = JSON.parse(localStorage.getItem(indexStorageKey(ns)) ?? '[]')
    return Array.isArray(value) && value.every(item => typeof item === 'string') ? value as string[] : []
  } catch {
    return []
  }
}

function writeIndex(ns: ColdNamespace, keys: readonly string[]): void {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(indexStorageKey(ns), JSON.stringify(keys)) } catch { /* quota */ }
}

function pruneIndex(ns: ColdNamespace, mutate: (keys: string[]) => string[]): void {
  writeIndex(ns, mutate(indexOf(ns)))
}

function touchIndex(ns: ColdNamespace, key: string): void {
  if (typeof localStorage === 'undefined') return
  const keys = [key, ...indexOf(ns).filter(item => item !== key)]
  while (keys.length > MAX_KEYS) {
    const stale = keys.pop()
    if (stale === undefined) break
    void idbDelete(entryKey(ns, stale))
    localStorage.removeItem(mirrorStorageKey(entryKey(ns, stale)))
  }
  writeIndex(ns, keys)
}

// Only the latest receipt of each editing stream can release a desktop close.
// A failed receipt remains here until the draft is saved, retried or discarded.
const pendingDrafts = new Map<Promise<boolean>, (() => void) | null>()

/** A retry after space is available belongs to the last failed version, even after its editor unmounted. */
export function retryFailedDrafts() {
  for (const retry of Array.from(pendingDrafts.values())) retry?.()
}

/** Wait for writes from every project in this window, including unmounted layouts. */
export async function draftWritesReady(): Promise<boolean> {
  await Promise.allSettled(pendingDrafts.keys())
  return pendingDrafts.size === 0
}

export interface DraftChoices { readonly index: number; readonly total: number }

type DraftNamespace = Extract<ColdNamespace, `${string}-draft`>

/** Enumerate identifiers without loading document bodies, including large database-only drafts.
 * @param ns Draft family to inspect.
 * @param prefix Exact original with separator, or a prefix for the document list.
 * @returns Distinct version keys, newest first within each original.
 */
export async function draftKeys(ns: DraftNamespace, prefix: string) {
  const mirror = mirrorStorageKey(entryKey(ns, ''))
  const keys = new Set<string>()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)
      if (name?.startsWith(mirror + prefix)) keys.add(name.slice(mirror.length))
    }
  } catch { /* The database can still have a complete draft. */ }
  const database = await openDb()?.catch(() => undefined)
  if (database) {
    const from = entryKey(ns, prefix)
    await new Promise<void>(resolve => {
      const request = database.transaction(STORE).objectStore(STORE).getAllKeys(IDBKeyRange.bound(from, from + '\uffff'))
      request.onsuccess = () => {
        for (const name of request.result) if (typeof name === 'string') keys.add(name.slice(ns.length + 1))
        resolve()
      }
      request.onerror = () => resolve()
    }).catch(() => undefined)
  }
  return [...keys].sort().reverse()
}

/**
 * [设计意图] 同一作品的两个窗口可以同时留下未保存版本。每次改动形成新编号，
 * 只接替本窗口确实读到的那一版。清理和成功回执都只认这一份，旧版单条草稿仍可取回。
 * 两份都未保存时逐份查看。存储失败不能为了腾位置删掉别人的版本。
 * @param ns Recovery data for documents or project layouts.
 * @param key Stable owner and original, independent of the active conversation.
 * @param previous Earlier storage keys for the same original only.
 * @returns A handle belonging to one editing stream.
 */
export function draftBackup<T>(ns: DraftNamespace, key: string, previous?: string | readonly string[]) {
  const acquire = (id: string) => ({ id, ...claimDraft(mirrorStorageKey(entryKey(ns, id))) })
  // A failed rotation must keep the preceding recoverable version until this stream
  // either secures a newer version or resolves its draft by saving or discarding it.
  const held = new Set<ReturnType<typeof acquire>>()
  let current: ReturnType<typeof acquire> | undefined
  let saved = Promise.resolve(true)
  function drop(record: ReturnType<typeof acquire>, remove: boolean) {
    if (!held.delete(record)) return
    if (remove) void removeCold(ns, record.id).then(record.release)
    else record.release()
  }
  let more: DraftChoices | undefined
  function save(value: T, address?: string): Promise<boolean> {
    const next = acquire(key + '\u001f' + String(Date.now()).padStart(15, '0') + '-' + crypto.randomUUID() + (address ? '\u001f' + address : ''))
    const prior = current
    held.add(next)
    current = next
    pendingDrafts.delete(saved)
    saved = Promise.resolve(persistCold(ns, next.id, value, prior?.id)).then(ok => {
      if (!held.has(next)) return false
      if (ok) {
        if (current === next) pendingDrafts.delete(saved)
        for (const record of held) {
          if (record === next) break
          drop(record, record !== prior)
        }
      } else {
        drop(next, false)
        if (current === next) pendingDrafts.set(saved, () => { void save(value, address) })
      }
      return !!ok && current === next
    })
    pendingDrafts.set(saved, null)
    return saved
  }
  return {
    get more() { return more },
    get saved() { return saved },
    async load() {
      const choices: string[] = []
      const older = typeof previous === 'string' ? [previous] : previous ?? []
      for (const owner of new Set([key, ...older])) {
        choices.push(...await draftKeys(ns, owner + '\u001f'))
        if (await readCold<T>(ns, owner) !== undefined) choices.push(owner)
      }
      const index = current ? choices.indexOf(current.id) : -1
      let selected: typeof current
      let result: T | undefined
      const free = new Set<string>()
      for (let offset = 1; offset <= choices.length; offset++) {
        const id = choices[(index + offset) % choices.length]!
        const claim = acquire(id)
        if (await claim.ready) {
          if (!selected) result = await readCold<T>(ns, id)
          if (result !== undefined) {
            free.add(id)
            if (!selected) {
              selected = claim
              continue
            }
          }
        }
        claim.release()
      }
      const available = choices.filter(id => free.has(id))
      for (const record of held) drop(record, false)
      current = selected
      if (selected) held.add(selected)
      saved = Promise.resolve(true)
      more = selected && available.length > 1 ? { index: available.indexOf(selected.id) + 1, total: available.length } : undefined
      return result
    },
    save,
    clear() {
      if (!current) return
      pendingDrafts.delete(saved)
      for (const record of held) drop(record, true)
      saved = Promise.resolve(true)
      if (more) more = { index: 0, total: more.total - 1 }
      current = undefined
    },
  }
}
