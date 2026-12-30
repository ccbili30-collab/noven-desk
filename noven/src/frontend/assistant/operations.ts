import type { OriginalPage } from 'noven-protocol'
import { words as t } from './words.ts'

type Entry = OriginalPage['entries'][number]
const completed = new Set(['completed', 'success', 'done'])

/** [设计意图] 收信、对照都排除进度、片段与异常。整轮状态只证明末条答复。
 * 原应用通常不给旧消息单独标记，旧文仍可由人选来对照，但下一句提问无法证明它已完成。
 * 只有获得逐条完成凭据才能自动确认较早的答复，不能用最新一轮替它签收。 */
export function replyAt(page: OriginalPage, index: number) {
  const row = page.entries[index]
  if (!row || row.kind !== 'message' || row.role !== 'assistant' || row.pending || row.shortened) return
  if (!row.text.trim() || operation(row) || (row.state && !completed.has(row.state))) return
  const next = page.entries[index + 1]
  if (next) {
    if (next.kind !== 'message' || next.role !== 'user') return
    return row.state ? 'complete' : 'historical'
  }
  if (page.state === 'done' || (page.state === 'idle' && row.state)) return 'complete'
}

// Orca's text export emits image views and child tasks as assistant messages.
// Match only complete host markers. Prose quoting the same words stays visible.
const agent = /^(Kicked off|Ran) subagent ([\p{L}\p{N}_.\/-]+(?: [\p{L}\p{N}_.\/-]+){0,9})(?: \((failed|stopped|unverifiable)\))?$/u

/** Share the same classification between folded operations and delivery checks. */
export function operation(row?: Entry) {
  if (!row || row.pending) return
  if (row.kind === 'tool') return { name: row.text, state: row.state }
  if (row.kind !== 'message' || !['assistant','system'].includes(row.role) || row.shortened) return
  if (row.text === 'Viewed image\n[image]') return { name: t.viewedImage, state: row.state }
  const task = row.text.length <= 160 && row.text.match(agent)
  if (task)
    return {
      name: (task[1] === 'Kicked off' ? t.dispatched : t.childTask) + ' · ' + task[2],
      state: task[3] || (task[1] === 'Ran' ? t.finished : ''),
    }
}
