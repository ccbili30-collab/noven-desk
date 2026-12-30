import { privateWorkText } from '../../protocol/studio-private-text.ts'
import { textDigest } from '../../protocol/text-digest.ts'
import type { StudioRoute } from '../../protocol/studio-route.ts'
import type { FileChange, StudioActivity } from '../../protocol/studio-work.d.ts'
import { changesInContext, type Phrase } from './change-fragment.ts'

/** 走到树节点之前和移动途中都要核对原件。后一次写入可以更新同一路径的原件凭据。 */
export function matchesVisit(
  request: StudioRoute,
  current: StudioActivity | null,
  fileId: string,
  changedAt?: number
) {
  if (!current || current.session !== request.session || current.root !== request.root ||
      current.work.turn !== request.turn) return false
  const { edits, read, step, parallel } = current.work
  const witnessed = request.read?.match?.original
  if (witnessed && witnessed.fileId !== fileId) return false
  const change = edits.find(item => item.path === request.path)
  if (request.edit && !change) return false
  if (change && (request.edit || change.at >= request.at)) {
    if (change.changeKind === 'deleted') return false
    if (change.original) return change.original.fileId === fileId
  }
  for (const call of [read, step, ...(parallel ?? [])]) {
    if (call?.at !== request.at) continue
    const source = call?.originals?.find(item => item.path === request.path)
    if (source) return source.file.fileId === fileId
  }
  if (witnessed && changedAt === request.at && Number.isSafeInteger(request.at) && request.at > 0) return true
  // Earlier visits may no longer have a signed read. Never trust a path alone or the
  // modification time, which a same-name replacement can inherit from the old file.
  return changedAt !== undefined && Number.isSafeInteger(changedAt) && changedAt > 0 &&
    Number.isSafeInteger(request.at) && changedAt < request.at
}

export type PageText = { text: string; span: readonly [number, number]; line: number }
export type SourcePassage = { before?: PageText; after: PageText }
type Region = { at: number; added: Phrase[]; removed: Phrase[] }

const full = (part: Phrase) => part.before + part.text + part.after
function offset(rows: readonly string[], index: number) {
  let pos = 0
  for (let i = 0; i < index; i++) pos += rows[i]!.length + 1
  return pos
}

/** All positions refer to the saved file. A repeated line without a number is ambiguous. */
function locate(rows: string[], change: FileChange) {
  if (
    change.clipped ||
    change.changeKind === 'deleted' ||
    change.lines.some((row) => privateWorkText(row.text))
  )
    return
  if (
    change.lines.some(
      (row) => row.kind === 'context' && row.line && rows[row.line - 1] !== row.text
    )
  )
    return
  // A gap separates numbered hunks. It never replaces the intervening lines in the document.
  if (change.lines.some(row => row.kind === 'gap') && change.lines.some((row, i, all) =>
    row.kind === 'gap'
      ? !!row.text || !i || i === all.length - 1 || all[i - 1]?.kind === 'gap'
      : !row.line || !Number.isSafeInteger(row.line) || row.line < 1
  )) return
  const lines = changesInContext(change.lines)
  const regions: Region[] = []
  let limit = 0
  for (let i = 0; i < lines.length;) {
    if (lines[i]!.kind === 'context' || lines[i]!.kind === 'gap') {
      i++
      continue
    }
    const start = i
    while (i < lines.length && lines[i]!.kind !== 'context' && lines[i]!.kind !== 'gap') i++
    const group = lines.slice(start, i)
    const added = group.filter((part) => part.kind === 'add')
    const removed = group.filter((part) => part.kind === 'del')
    const newRows = added.map(full)
    const first = added[0]?.line
    const matches = (n: number) => newRows.every((row, j) =>
      row === rows[n + j] && (!added[j]?.line || added[j]!.line === n + j + 1))
    let at = first ? first - 1 : -1
    if (!added.length) {
      const next = lines[i],
        previous = lines[start - 1]
      if (next?.line && next.text === rows[next.line - 1]) at = next.line - 1
      else if (previous?.line && previous.text === rows[previous.line - 1]) at = previous.line
    } else if (!first) {
      for (let n = 0; n < rows.length; n++) {
        if (rows[n] !== newRows[0] || !matches(n)) continue
        if (at !== -1) return
        at = n
      }
    }
    if (!Number.isSafeInteger(at) || at < limit || at > rows.length || !matches(at)) return
    regions.push({ at, added, removed })
    limit = at + added.length
  }
  return regions
}

function revert(rows: string[], regions: Region[], from: number) {
  const text = rows.slice()
  for (let i = regions.length - 1; i >= from; i--) {
    const group = regions[i]!
    text.splice(group.at, group.added.length, ...group.removed.map(full))
  }
  return text
}

function page(rows: string[], at: number, parts: Phrase[]): PageText {
  const text = rows.join('\n')
  const pos = Math.min(text.length, offset(rows, at))
  const left = parts[0]?.before.length ?? 0,
    right = parts.at(-1)?.after.length ?? 0
  const end = pos + parts.map(full).join('\n').length - right
  return { text, line: Math.max(1, Math.min(rows.length, at + 1)), span: [pos + left, Math.max(pos + left, end)] }
}

async function reading(
  rows: string[],
  read: NonNullable<StudioRoute['read']>
): Promise<SourcePassage | undefined> {
  const { start, end, digest } = read
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    end < start ||
    end > rows.length
  )
    return
  const body = rows.slice(start - 1, end).join('\n')
  if ((await textDigest(body)) !== digest) return
  const pos = offset(rows, start - 1)
  const length = read.match?.length ?? body.length
  const from = read.match?.offset ?? 0
  if (read.match && (start !== end || !Number.isSafeInteger(length) || !Number.isSafeInteger(from) ||
      from < 0 || length < 0 || from + length > body.length)) return
  return { after: { text: rows.join('\n'), line: start, span: [pos + from, pos + from + length] } }
}

/**
 * [设计意图] 作者看到读取时，助手可能已经改完。先核对原件版本和改动位置，
 * 同一原件每一步都有记录且前后能对应时才往前还原。读过的段落必须逐字相符，
 * 其余正文只供定位，不声称是当时的整份文件。
 */
export async function sourcePassage(
  request: StudioRoute,
  content: string,
  change: FileChange | undefined,
  version: { revision: string; changedAt: number },
  earlier: readonly FileChange[] = []
): Promise<SourcePassage | undefined> {
  if (content.length > 300000 || content.includes('\0') || privateWorkText(content)) return
  let rows = content.replace(/\r\n?/g, '\n').split('\n')
  if (!Number.isSafeInteger(version.changedAt) || !Number.isSafeInteger(request.at)) return
  const witnessed = request.read?.match?.original
  if (witnessed && witnessed.revision !== version.revision) return
  if (request.read && (version.changedAt < request.at || (witnessed && version.changedAt === request.at))) {
    return reading(rows, request.read)
  }
  if (
    !change || request.path !== change.path || change.at < version.changedAt ||
    (change.original && change.original.revision !== version.revision) ||
    (request.read && version.changedAt === request.at)
  ) return
  let step: FileChange | undefined = change
  while (step && Number.isSafeInteger(step.at)) {
    const regions = locate(rows, step)
    if (!regions?.length) return
    const overwrite = step.changeKind === 'edited' && step.lines.every((line) => line.kind === 'add')
    if (request.edit && request.edit.id === step.id) {
      const number = request.edit.region
      const region = regions[number]
      if (!region) return
      return {
        ...(!overwrite && { before: page(revert(rows, regions, number), region.at, region.removed) }),
        after: page(revert(rows, regions, number + 1), region.at, region.added)
      }
    }
    if (overwrite || (step.changeKind && step.changeKind !== 'edited')) return
    const prior: number | undefined = step.priorAt
    if (prior !== undefined && (!prior || prior >= step.at)) return
    rows = revert(rows, regions, 0)
    if (request.read) {
      if (step.at <= request.at || prior === request.at) return
      if (prior === undefined || prior < request.at) return reading(rows, request.read)
    }
    if (prior === undefined) return
    step = earlier.find(item => item.path === request.path && item.at === prior)
  }
}
