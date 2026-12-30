import type { OriginalPage } from './conversation.ts'

type Row = OriginalPage['entries'][number]
type Context = { trail: string[]; through: number }

export interface Position {
  /** Order within the outstanding queue, independent of the visible transcript. */
  serial?: number
  key?: string
  occurrence?: number
  context?: Context
  limited?: true
  /** Earlier identical submissions that could not be located at send time. */
  blockedBy?: number[]
}

type Located = Position & { text?: string }
const validKey = (key: unknown): key is string => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key)
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0

export function restorePosition(raw: Partial<Position>): Position {
  const occurrence = positive(raw.occurrence) ? raw.occurrence : 1
  const result: Position = { occurrence }
  if (validKey(raw.key)) result.key = raw.key
  if (positive(raw.serial)) result.serial = raw.serial
  if (raw.limited) result.limited = true
  if (Array.isArray(raw.blockedBy) && raw.blockedBy.length && raw.blockedBy.every(positive))
    result.blockedBy = raw.blockedBy.slice()
  const c = raw.context
  if (c && Array.isArray(c.trail) && c.trail.length >= 2 && c.trail.length <= 100
    && c.trail.every(k => k === '' || validKey(k))
    && Number.isSafeInteger(c.through) && c.through >= 0 && c.through < occurrence) {
    result.context = { trail: c.trail, through: c.through }
  }
  return result
}

const matches = (row: Row, item: Located) =>
  row.kind === 'message' && row.role === 'user' && !row.shortened &&
  (item.key ? item.key === row.key : !!item.text && row.text.trim() === item.text.trim())

function samePrompt(a: Located, b: Located) {
  return a.key && b.key ? a.key === b.key : !!a.text && a.text.trim() === b.text?.trim()
}

const cut = (page: OriginalPage) => page.limited || page.entries.some(row => row.shortened)
const trailOf = (rows: Row[]) => rows.map(row => row.key ?? '')

/** [设计意图] 原应用历史没有发送编号。只在待核对时保留最多一百条消息的内容摘要。
 * 必须是旧末尾与新开头连续重叠，且两边各只有一处可对应。相同的末几句、
 * 同文次数或者从末尾算的距离都不能单独证明连续。工具行不参与文字定位。 */
function sharedLength(old: string[], fresh: string[]) {
  function samePrefix(rows: string[], start: number, length: number) {
    for (let i = 0; i < length; i++) if (rows[start + i] !== fresh[i]) return false
    return true
  }
  let size = 0
  for (let length = 1; length <= Math.min(old.length, fresh.length); length++) {
    if (!samePrefix(old, old.length - length, length)) continue
    if (size) return 0
    size = length
  }
  if (size < 2 || fresh.slice(0, size).filter(Boolean).length < 2) return 0
  for (let i = 0; i < old.length - size; i++) if (samePrefix(old, i, size)) return 0
  for (let i = 1; i <= fresh.length - size; i++) if (samePrefix(fresh, i, size)) return 0
  return size
}

function contextBefore(page: OriginalPage, through: number) {
  const rows = page.entries.filter(row => row.kind === 'message')
  // The live assistant's last fragment can still change without a new row.
  if (rows.at(-1)?.role !== 'user' && page.state !== 'done' && page.state !== 'idle') rows.pop()
  if (rows.length >= 2) return { trail: trailOf(rows), through }
}

function locate(page: OriginalPage, item: Position) {
  const occurrence = item.occurrence ?? 1
  if (!cut(page) && !item.limited) return { start: 0, remaining: occurrence }
  if (!item.context) return
  const rows = page.entries.filter(row => row.kind === 'message')
  const shared = sharedLength(item.context.trail, trailOf(rows))
  if (!shared) return
  const end = page.entries.indexOf(rows[shared - 1]!)
  return { start: end + 1, remaining: occurrence - item.context.through }
}

export function promptAt(page: OriginalPage, item: Located) {
  if (item.blockedBy?.length) return -1
  const location = locate(page, item)
  if (!location) return -1
  let left = location.remaining
  for (let i = location.start; i < page.entries.length; i++) {
    const row = page.entries[i]!
    if (row.kind === 'message' && row.role === 'user' && row.shortened) return -1
    if (matches(row, item) && --left === 0) return i
  }
  return -1
}

export function nextPrompt(page: OriginalPage, pending: Located[], text: string, key?: string): Position {
  const prompt = { text, ...(key && { key }) }
  const through = page.entries.filter(row => matches(row, prompt)).length
  const blockedBy: number[] = []
  let count = through, serial = 0
  for (const item of pending) {
    serial = Math.max(serial, item.serial ?? 0)
    if (!samePrompt(prompt, item)) continue
    // A ticket awaiting a preceding decision still occupies its own local slot.
    const previous = locate(page, item)
    if (!previous) {
      if (item.serial) blockedBy.push(item.serial)
      continue
    }
    const before = page.entries.slice(0, previous.start).filter(row => matches(row, prompt)).length
    count = Math.max(count, before + previous.remaining)
  }
  const context = contextBefore(page, through)
  return {
    serial: serial + 1, occurrence: count + 1,
    ...(key && { key }),
    ...(blockedBy.length && { blockedBy }),
    ...(context && { context }),
    ...(cut(page) && { limited: true }),
  }
}

export function afterRefusal<T extends Located>(entry: Located, item: T): T {
  if (!samePrompt(entry, item)) return item
  if (entry.serial && item.blockedBy?.includes(entry.serial)) {
    const next = { ...item }
    const remaining = item.blockedBy.filter(id => id !== entry.serial)
    if (remaining.length) next.blockedBy = remaining
    else delete next.blockedBy
    return next
  }
  if (!item.occurrence || item.occurrence <= (item.context?.through ?? 0) + 1) return item
  return { ...item, occurrence: item.occurrence - 1 }
}
