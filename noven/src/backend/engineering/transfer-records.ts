import type { OriginalPlacement } from 'noven-ledger/workspace'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { readProjectText, replaceProjectText, resolveAppHome } from 'noven-ledger'
import type { Checkout, ReviewedFile, TransferRecord } from 'noven-protocol'
import { EngineeringError } from './native.ts'
import { fingerprint } from './source.ts'
import { type Stamp, stale } from './source-mutations.ts'

export interface Entry extends Pick<ReviewedFile, 'kind' | 'path' | 'from'> {
  copyFileId?: string
  before?: Stamp
  after?: Stamp
  reverted?: boolean
  placement?: OriginalPlacement
  previous?: { id: string; text?: string }
}
export interface Batch extends Omit<TransferRecord, 'paths'> {
  project: string
  sourceId: string
  folders: [string, string][]
  items: Entry[]
}

export function startRecord(origin: Checkout, copy: Checkout, items: Entry[]): Batch {
  return {
    project: origin.id,
    sourceId: copy.id,
    folders: [],
    id: randomUUID(),
    branch: origin.branch,
    base: origin.head,
    source: copy.branch,
    createdAt: Date.now(),
    state: 'applying',
    items,
  }
}
export function summary({ project: _, sourceId: _source, folders: _folders, items, ...record }: Batch): TransferRecord {
  return { ...record, paths: items.filter((row) => !row.reverted).map((row) => row.path) }
}

/**
 * [设计意图] 先记下要改的原件身份与内容摘要，再操作。正文从版本库或作品废纸篓核对，
 * 仅连续采纳时额外保存上一轮已核对的未提交原文，按上一轮的摘要核对。重启不重放操作。
 */
export async function journal(origin: Checkout) {
  const storage = join(resolveAppHome(), 'transfers-' + origin.id + '.json')
  let content = await readProjectText(storage)
  const batches: Batch[] = content ? JSON.parse(content) : []
  if (!Array.isArray(batches) || batches.some((batch) => batch.project !== origin.id || !Array.isArray(batch.items)))
    stale()
  return {
    batches,
    get revision() {
      return fingerprint([content])
    },
    find(id: unknown) {
      const found = batches.find((batch) => batch.id === id && batch.state !== 'reverted')
      if (!found || found.base !== origin.head || found.branch !== origin.branch) stale()
      return found
    },
    async save() {
      const data = JSON.stringify(batches)
      if (Buffer.byteLength(data) > 8 * 1024 * 1024) throw new EngineeringError('large')
      await replaceProjectText(storage, content, data)
      content = data
    },
  }
}
export type Journal = Awaited<ReturnType<typeof journal>>

/** Recognise an earlier single-file receipt. The normal review still checks Git, identity and actual bytes. */
export async function previousEdit(origin: Checkout, path: string, records: Journal, mode: number) {
  const found = records.batches.find(
    (batch) =>
      batch.base === origin.head &&
      batch.branch === origin.branch &&
      batch.items.some((entry) => entry.path === path && !entry.reverted),
  )
  if (found) return found
  const key = fingerprint([origin.id, path])
  const content = await readProjectText(join(resolveAppHome(), 'adoption-' + key + '.json'))
  if (!content || records.batches.some((batch) => batch.id === key)) return
  const old = JSON.parse(content)
  if (
    old.project !== origin.id ||
    old.branch !== origin.branch ||
    old.head !== origin.head ||
    old.path !== path ||
    typeof old.fileId !== 'string' ||
    typeof old.original !== 'string' ||
    typeof old.applied !== 'string'
  )
    return
  const version = (text: string) => ({ fileId: old.fileId, mode, hash: fingerprint([text]) })
  const prior = startRecord(origin, origin, [
    { kind: 'edit', path, before: version(old.original), after: version(old.applied) },
  ])
  prior.id = key
  prior.state = 'applied'
  records.batches.push(prior)
  return prior
}

/** An older transfer never authorizes overwriting newer work, even if the bytes happen to be identical. */
export function latestEntries(origin: Checkout, batches: readonly Batch[]) {
  const latest = new Map<string, { batch: Batch; after: Stamp | undefined }>()
  for (const batch of batches) {
    if (batch.base !== origin.head || batch.branch !== origin.branch || batch.state === 'reverted') continue
    for (const item of batch.items) {
      if (item.reverted) continue
      if (!latest.has(item.path)) latest.set(item.path, { batch, after: item.after })
      if (item.from && !latest.has(item.from)) latest.set(item.from, { batch, after: undefined })
    }
  }
  return latest
}

/** Replay only the still-applied moves in this copy. The initial identity
 * index belongs to the checkout, while the author's file can be several
 * successful reviews ahead of that index. Never rewrite it during preview. */
export function adoptedNames(copy: Checkout, records: Journal, names: Map<string, string>) {
  const identities = new Map([...names].map(([id, path]) => [path, id]))
  for (const batch of [...records.batches].reverse()) {
    if (
      batch.state !== 'applied' ||
      batch.sourceId !== copy.id ||
      batch.base !== copy.head ||
      batch.branch !== copy.sourceBranch
    )
      continue
    for (const item of batch.items) {
      if (item.reverted) continue
      const old = item.from ?? item.path
      const id = item.copyFileId ?? identities.get(old)
      if (!id) continue
      identities.delete(old)
      if (item.kind === 'delete') names.delete(id)
      else {
        identities.set(item.path, id)
        names.set(id, item.path)
      }
    }
  }
  return names
}

export function previousBytes(entry: Entry, records: Journal, base: string | undefined) {
  if (!entry.previous) return base
  const earlier = records.find(entry.previous.id)
  const path = entry.from ?? entry.path
  const item = earlier.items.find((row) => !row.reverted && (row.path === path || row.from === path))
  if (!item || earlier.state !== 'applied') stale()
  const checked = item.from === path ? undefined : item.after
  if (
    checked?.hash !== entry.before?.hash ||
    checked?.fileId !== entry.before?.fileId ||
    checked?.mode !== entry.before?.mode
  )
    stale()
  return entry.previous.text
}
