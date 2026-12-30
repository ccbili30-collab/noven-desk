import { duration } from '../../controls/motion/timing.ts'
import { graphemes } from './change-fragment.ts'
import type { PageText } from './source-passage.ts'

export type EditFrame = PageText & {
  phase: 'erase' | 'type' | 'fade-out' | 'fade-in'
  hold: number
}

/**
 * [设计意图] 作者要在原处看清哪些字消失、哪些字填上。短句按完整字符退格和填入。
 * 换行或长段逐字修改会反复挤动后文，因此只在核实过的两种排版之间淡出淡入。
 * 只有前后文位置稳定才逐字显示。任何中间文字都只供观看，不得写回原件。
 */
export function* editFrames(before: PageText, after: PageText): Generator<EditFrame> {
  const [start, end] = before.span
  const [at, to] = after.span
  const old = before.text.slice(start, end)
  const fresh = after.text.slice(at, to)
  const left = before.text.slice(0, start)
  const right = before.text.slice(end)
  const single =
    start === at &&
    old.length + fresh.length <= 128 &&
    !/[\r\n]/.test(old + fresh) &&
    left === after.text.slice(0, at) &&
    right === after.text.slice(to)
  const remove = single ? graphemes(old) : []
  const insert = single ? graphemes(fresh) : []
  const count = remove.length + insert.length
  if (!single || count > 14) {
    /* 单独增删一个空行时只有换行符变化，保留空行一侧的插入点。 */
    const blank = !old && !fresh
    if (old || (blank && before.text.length > after.text.length))
      yield { ...before, phase: 'fade-out', hold: duration.ceremony }
    if (fresh || (blank && before.text.length < after.text.length))
      yield { ...after, phase: 'fade-in', hold: duration.settle }
    return
  }
  const hold = Math.min(duration.shift, Math.round(duration.beam / Math.max(1, count)))
  const change = (part: string, phase: 'erase' | 'type'): EditFrame => ({
    text: left + part + right,
    line: after.line,
    span: [start, start + part.length],
    phase,
    hold: part ? hold : duration.panel
  })
  while (remove.length) {
    remove.pop()
    yield change(remove.join(''), 'erase')
  }
  let added = ''
  for (const character of insert) {
    added += character
    yield change(added, 'type')
  }
}
