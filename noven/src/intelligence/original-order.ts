import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { readProjectText, replaceProjectText, resolveAppHome, withStorageQueue } from 'noven-ledger'
import { originalMessageKey, type LinkedChat, type OriginalPage, type OriginalSubmission, type OriginalVerdict, type PriorReceipt } from 'noven-protocol'
import { adjustment, decide, earlier, reserve, retire, type Order } from './original-sequence.ts'

/** [设计意图] 同一场原对话只有一份发言次序。以原地址串行占位后再交给原应用，
 * 即使在收到编号前关窗也不重发。原应用的发言没有回执编号，只能对照内容摘要。
 * 此处没有正文、引用、权限、草稿或可执行动作。只向发起项目交还它自己的位置。
 * 若原应用将来提供逐条编号，应直接按编号核对。 */
type Delivery = { ticket: string; queued: boolean } | { refused: true }

export function originalOrder(chat: LinkedChat, owner: string) {
  const binding = createHash('sha256').update(JSON.stringify([chat.id, chat.agent, chat.workspace, chat.directory])).digest('hex')
  const dir = join(resolveAppHome(), 'links', 'orders')
  const path = join(dir, binding + '.json')
  function change<T>(action: (order: Order, save: () => Promise<void>) => Promise<T>) {
    return withStorageQueue(path, async () => {
      let raw = await readProjectText(path)
      const order: Order = raw === null ? { slots: [], recent: [] } : JSON.parse(raw)
      const save = async () => {
        if (raw === null && !order.slots.length && !order.recent.length) return
        const next = JSON.stringify(order)
        if (next === raw) return
        if (raw === null) await mkdir(dir, { recursive: true, mode: 0o700 })
        await replaceProjectText(path, raw, next)
        raw = next
      }
      const result = await action(order, save)
      await save()
      return result
    })
  }

  return {
    send(text: string, history: () => Promise<OriginalPage>, verify: () => Promise<void>,
      dispatch: () => Promise<Delivery>): Promise<OriginalSubmission> {
      return change<OriginalSubmission>(async (order, save) => {
        const page = await history()
        const slot = reserve(order, owner, page, text, await originalMessageKey('user', text))
        await save()
        // A changed address or reference prevented submission. Once dispatch starts,
        // an interrupted response is ambiguous and must keep its reserved position.
        try {
          await verify()
        } catch (error) {
          order.slots.pop()
          await save()
          throw error
        }
        const receipt = await dispatch()
        if ('refused' in receipt) {
          order.slots.pop()
          return receipt
        }
        slot.ticket = receipt.ticket
        slot.waiting = true
        return { ...receipt, binding, position: slot.position, ...(slot.checking && { checking: true }) }
      })
    },
    async receipt(ticket: string, wait: (ticket: string) => Promise<OriginalVerdict>): Promise<OriginalVerdict> {
      const foreign = await change(async order => {
        const row = order.slots.find(row => row.ticket === ticket) ?? order.recent.find(row => row.ticket === ticket)
        return row && row.owner !== owner
      })
      if (foreign) return { status: 'unproven' }
      const result = await wait(ticket)
      await change(async order => {
        const slot = order.slots.find(row => row.owner === owner && row.ticket === ticket)
        if (slot) decide(order, slot, result.status)
      })
      return result
    },
    read(page: OriginalPage, checking: string[], watching: string[], legacy: PriorReceipt[], unbound: string[],
      wait: (ticket: string) => Promise<OriginalVerdict>) {
      return change(async order => {
        page.binding = binding
        if (unbound.length) {
          // Check ownership before importing old records or retiring visible positions.
          const owned = new Set([...order.slots, ...order.recent].filter(row => row.owner === owner).map(row => row.ticket))
          page.owned = unbound.filter(ticket => owned.has(ticket))
        }
        // Old outboxes predate the shared order. Their receipts can reserve positions,
        // never create actions. Re-reading the same receipt is idempotent.
        for (const { ticket, key, occurrence } of legacy) {
          if (order.slots.some(row => row.ticket === ticket) || order.recent.some(row => row.ticket === ticket)) continue
          const serial = (order.slots.at(-1)?.position.serial ?? 0) + 1
          order.slots.push({ owner, ticket, position: { serial, key, occurrence },
            ...(watching.includes(ticket) && { waiting: true }) })
        }
        const requested = order.slots.filter(row => row.owner === owner && row.checking &&
          row.ticket && checking.includes(row.ticket))
        // A preceding project can be closed. Inspect one earlier receipt per read, never its
        // project, grants, draft or actions. Leave tickets already polled by this window alone.
        const candidates = [...new Set(requested.map(slot => earlier(order, slot)))]
          .filter(slot => slot?.ticket && !watching.includes(slot.ticket))
        const prior = candidates.find(slot => slot!.position.serial! > (order.inspected ?? 0)) ?? candidates[0]
        if (prior?.ticket) {
          const decision = await wait(prior.ticket).catch(() => undefined)
          if (decision) decide(order, prior, decision.status)
          if (candidates.length > 1) order.inspected = prior.position.serial!
          else delete order.inspected
        }
        const settled = requested.filter(slot => !earlier(order, slot)).map(adjustment)
        for (const item of order.recent) {
          if (item.owner === owner && checking.includes(item.ticket)) settled.push(item)
        }
        if (settled.length) page.confirmed = Object.fromEntries(settled.map(row => [row.ticket, row.position]))
        retire(order, page)
        return page
      })
    },
  }
}
