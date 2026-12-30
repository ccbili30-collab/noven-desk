import type { ReviewedFile, TransferReview } from 'noven-protocol'
import { labels } from './locales.ts'

const t = labels.transfer

export interface ReviewRow {
  path: string
  file?: ReviewedFile
  problem?: string
  already?: boolean
}
export function reviewRows(result: TransferReview) {
  const rows = new Map<string, ReviewRow>()
  for (const file of result.files) rows.set(file.path, { path: file.path, file })
  for (const { path, reason } of result.conflicts) {
    if (reason !== 'failed') rows.set(path, { ...rows.get(path), path, problem: reason })
  }
  for (const path of result.already ?? []) rows.set(path, { path, already: true })
  return [...rows.values()]
}

export function describeRow(row: ReviewRow, undo: boolean) {
  if (row.problem) return t.conflictTitle
  if (row.already) return t.already
  if (!row.file) return ''
  const { kind } = row.file
  if (!undo) return t[kind]
  switch (kind) {
    case 'create':
      return t.remove
    case 'move':
      return t.restoreMove
    case 'delete':
      return t.restoreDelete
    case 'edit':
      return t.restoreEdit
  }
}

export function effectOf(row: ReviewRow, undo: boolean) {
  if (row.problem) return 'conflict'
  const kind = row.file?.kind
  if (!undo) return kind
  if (kind === 'create') return 'delete'
  if (kind === 'delete') return 'create'
  return kind
}

export function issue(reason: string) {
  if (reason === 'large') return t.tooBig
  if (reason === 'failed') return t.failed
  if (reason === 'staleFile' || reason === 'stale') return t.conflict
  return t.incompatible
}
