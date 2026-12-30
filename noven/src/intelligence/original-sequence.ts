import type { OriginalPage, OriginalVerdict } from 'noven-protocol'
import { afterRefusal, nextPrompt, promptAt, type Position as OriginalPosition } from '../protocol/recordPosition.ts'

/** The host owns one ordered sequence per linked identity. The owner is an opaque project digest. */
export interface Slot {
  owner: string
  position: OriginalPosition
  ticket?: string
  waiting?: true
  checking?: true
}
interface Adjustment {
  owner: string
  ticket: string
  position: Pick<OriginalPosition, 'serial' | 'occurrence' | 'blockedBy'>
}
export interface Order {
  slots: Slot[]
  recent: Adjustment[]
  inspected?: number
}

export function earlier(order: Order, slot: Slot) {
  return order.slots.find(row => row.waiting && row.position.key === slot.position.key &&
    row.position.serial! < slot.position.serial!)
}

export function decide(order: Order, slot: Slot, status: OriginalVerdict['status']) {
  if (!slot.waiting || status === 'timed_out' || status === 'unproven') return
  const index = order.slots.indexOf(slot)
  if (index < 0) return
  if (status === 'refused') {
    order.slots.splice(index, 1)
    for (const later of order.slots.slice(index)) later.position = afterRefusal(slot.position, later.position)
  } else delete slot.waiting
}

export function adjustment({ position, owner, ticket }: Slot): Adjustment {
  const { serial, occurrence, blockedBy } = position
  return { owner, ticket: ticket!, position: { serial: serial!, occurrence: occurrence!, ...(blockedBy && { blockedBy }) } }
}

export function retire(order: Order, page: OriginalPage) {
  order.slots = order.slots.filter(slot => {
    if (slot.waiting || earlier(order, slot) || promptAt(page, slot.position) < 0) return true
    // A response carrying a corrected position can be lost on the way to a closing window.
    // Keep only the last window of corrections, without any transcript digests.
    if (slot.checking && slot.ticket) order.recent.push(adjustment(slot))
    return false
  })
  order.recent = order.recent.slice(-100)
}

export function reserve(order: Order, owner: string, page: OriginalPage, text: string, key: string) {
  retire(order, page)
  const position = nextPrompt(page, order.slots.map(s => s.position), text, key)
  const slot: Slot = { owner, position }
  if (earlier(order, slot)) slot.checking = true
  order.slots.push(slot)
  return slot
}
