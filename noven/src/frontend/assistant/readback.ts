import type { OriginalPage, OriginalVerdict } from 'noven-protocol'
import { words as t } from './words.ts'
import { replyAt } from './operations.ts'

import { promptAt, restorePosition, afterRefusal, type Position } from '../../protocol/recordPosition.ts'

export interface Pending extends Position {
  text: string
  ticket: string
  stage: string
  /** Drafts survive an assistant change. A receipt can only match its original order. */
  binding?: string
  detached?: true
  /** A prior same-text submission may still be refused in another project. */
  checking?: true
  /** The user deliberately added this message to the current turn. */
  steer?: true
  /** Only this prefix was written by the person. The rest is used for readback alone. */
  bodyLength?: number
}

export function receipts(raw: unknown): Pending[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (typeof item === 'string') return [{ ticket: item, stage: '', text: '' }]
    if (typeof item?.ticket !== 'string' || typeof item.stage !== 'string' || typeof item.text !== 'string') return []
    return [
      {
        ticket: item.ticket,
        stage: item.stage,
        ...(typeof item.binding === 'string' && /^[a-f0-9]{64}$/.test(item.binding) && { binding:item.binding }),
        ...(item.detached === true && { detached:true as const, stage:'unseen' }),
        text: item.text,
        ...(item.checking === true && { checking: true as const }),
        ...(item.steer === true && { steer: true as const }),
        ...(Number.isSafeInteger(item.bodyLength) && item.bodyLength>0 && item.bodyLength<=item.text.length &&
          { bodyLength:item.bodyLength }),
        ...restorePosition(item),
      },
    ]
  })
}

export function authored(item: Pending) {
  return item.text.slice(0,item.bodyLength)
}

/**
 * [设计意图] 位置只由原对话统一校正。旧版仅按项目计数的回执没有摘要，
 * 只在这批旧记录之间修正同文顺序。即使别处先拿到拒绝，项目切回来也不能再扣一次。
 * 原记录没有编号时仍保留提醒，不靠项目名或其他项目的提醒猜测归属。
 */
export function settle(pending: Pending[], entry: Pending, status: OriginalVerdict['status'] | 'checked') {
  const index = pending.indexOf(entry)
  if (index < 0 || status === 'timed_out') return pending
  if (status === 'success') return pending.with(index, { ...entry, stage: 'syncing' })
  const remaining = pending.toSpliced(index, 1)
  if (status === 'refused' && !entry.key && entry.text.trim()) {
    for (let i = index; i < remaining.length; i++) {
      const row = remaining[i]!
      if (!row.key && !row.detached && row.binding === entry.binding) remaining[i] = afterRefusal(entry, row)
    }
  }
  return remaining
}

function visible(page: OriginalPage, item: Pending, steering: Set<number>) {
  if (!item.text) return false
  const at = promptAt(page, item)
  if (at < 0) return false
  // Two consecutive identical questions with one reply cannot distinguish two ordinary sends.
  const previous = page.entries[at - 1]
  if (!item.steer && previous?.kind === 'message' && previous.role === 'user' &&
      previous.text.trim() === item.text.trim()) return false
  let last = -1
  for (let index = at + 1; index < page.entries.length; index++) {
    const entry = page.entries[index]!
    /* [设计意图] 普通排队逐句核对。只在本项目主动插话且已确认位置和任务成功时，
     * 允许连续的同轮发言共用答复。原记录不带逐条回执编号，无法归属时保留提醒。 */
    if (entry.kind === 'message' && entry.role === 'user') {
      if (last >= 0 || !steering.has(index)) break
    } else last = index
  }
  return last >= 0 && replyAt(page, last) === 'complete'
}

export const waitingForHost = (item: Pending) => item.stage !== 'syncing' && item.stage !== 'unseen'

// Bound automatic reads if the request has rolled out of the host's window.
// A later manual refresh, focus or reopen can still complete the readback.
export function reconcile(pending: Pending[], page: OriginalPage, attempts: Map<string, number>) {
  if (page.reconnect) return pending
  const owned = new Set(page.owned)
  const aligned = pending.map(item => {
    if (item.detached) return item
    if (item.binding !== page.binding) {
      if (!item.binding && page.binding && owned.has(item.ticket)) item = { ...item, binding:page.binding }
      else return { ...item, detached:true as const, stage:'unseen' }
    }
    const position = item.checking && page.confirmed?.[item.ticket]
    if (!position || position.serial !== item.serial || !position.occurrence) return item
    const fixed = { ...item, occurrence: position.occurrence }
    delete fixed.checking
    if (position.blockedBy) fixed.blockedBy = position.blockedBy
    else delete fixed.blockedBy
    return fixed
  })
  const steering = new Set(aligned.filter(row => !row.detached && row.steer && !row.checking && !waitingForHost(row))
    .map(row => promptAt(page, row)))
  const unresolved = new Set<string>()
  return aligned.flatMap((item) => {
    if (item.detached) return [item]
    // A late refusal of an earlier twin can still change this prompt's position.
    if (waitingForHost(item)) {
      unresolved.add(item.text.trim())
      return [item]
    }
    if (unresolved.has(item.text.trim())) return [item]
    if (!item.checking && visible(page, item, steering)) return []
    if (page.state === 'working' || item.stage === 'unseen') return [item]
    const n = (attempts.get(item.ticket) ?? 0) + 1
    attempts.set(item.ticket, n)
    return n >= 10 && item.stage === 'syncing' ? [{ ...item, stage: 'unseen' }] : [item]
  })
}

export function deliveryLabel(item: Pending) {
  if (item.detached) return t.previousReceipt
  switch (item.stage) {
    case 'permission':
      return t.review
    case 'question':
      return t.answerOriginal
    case 'queued':
      return t.queuedOriginal
    case 'turn_running':
      return t.inProgress
    case 'submitted':
      return t.delivered
    case 'syncing':
      return t.syncing
    case 'unseen':
      return t.unseen
    default:
      return t.pending
  }
}
