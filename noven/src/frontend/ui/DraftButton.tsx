import type { DraftChoices } from './cold-store.ts'
import { Button } from './primitives.tsx'

/**
 * [设计意图] 同一份原件可能留下几份草稿。文稿、房间排版和对话设置都能逐份看。
 * 只切换眼前的版本，不写回原件。当前页正在保存时，先等这一笔结束。
 * @param props - active version, accessible action label and draft browser.
 * @returns the version count and an action when another draft exists.
 */
export function DraftButton({ more, label, disabled, onClick }: {
  more: DraftChoices | undefined
  label: string
  disabled?: boolean
  onClick: () => void
}) {
  if (!more) return null
  return <>
    {more.index > 0 && <span>{more.index} / {more.total}</span>}
    <Button size="sm" variant="ghost" disabled={!!disabled} onClick={onClick}>{label}</Button>
  </>
}
