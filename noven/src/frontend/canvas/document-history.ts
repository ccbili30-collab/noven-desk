/** 撤销属于这次打开的原件。切换视图和保存都不创建记录。 */
import { editorText, fileOffset, fileText, replacement } from './document-text.ts'

/** 文稿的撤销或重做命令。 */
export type Direction = 'undo' | 'redo'
/** 同一组排版输入共用标识，切换视图时丢弃编辑器本身。 */
export type RichEdit = { readonly group: object; readonly caret?: number | undefined; readonly action?: Direction }
/** 视图内保留排版选区，超过当前视图的记录再回到原件。 */
export interface FormattedHistory {
  move(direction: Direction): 'handled' | 'reset' | 'empty'
  focus(caret: number): boolean
}
/** 原文输入后的光标和实际输入类型。 */
export type SourceEdit = { readonly caret: number; readonly input: string }

type Change = ReturnType<typeof replacement>
type Step = Change & { readonly origin: RichEdit | SourceEdit; readonly time: number }

function join(previous: Step, edit: Change, origin: Step['origin'], time: number) {
  const last = previous.origin
  if ('group' in origin) return 'group' in last && last.group === origin.group
  if ('group' in last || last.input !== origin.input) return false
  // A single composition may pause while the author chooses a character.
  if (origin.input === 'insertCompositionText') return true
  if (time - previous.time > 500) return false
  switch (origin.input) {
    case 'insertText': return !edit.removed && edit.start === previous.start + previous.inserted.length
    case 'deleteContentBackward': return !edit.inserted && edit.start + edit.removed.length === previous.start
    case 'deleteContentForward': return !edit.inserted && edit.start === previous.start
    default: return false
  }
}

function apply(text: string, step: Change, direction: Direction) {
  const { start, removed, inserted } = step
  const undo = direction === 'undo'
  return text.slice(0, start) + (undo ? removed : inserted) + text.slice(start + (undo ? inserted : removed).length)
}

/** Store only the changes to the on-disk representation, including deleted line endings. */
export class DocumentHistory {
  private done: Step[] = []
  private undone: Step[] = []
  private separate = true
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** End the current typing group without clearing either side of the history. */
  split() {
    this.separate = true
  }

  /**
   * @param value 当前编辑器中的文字。
   * @param origin 编辑位置、输入分组或排版编辑器已处理的命令。
   * @param time 此次输入时间，供原文合并连续按键。
   * @returns 包含文首标记和原换行的文件内容。
   */
  edit(value: string, origin: Step['origin'], time = Date.now()) {
    if ('group' in origin && origin.action) {
      // A native undo is never a forward edit, even if the editor grouped several changes.
      return this.move(origin.action, value)?.text ?? this.text
    }
    const next = fileText(this.text, value, origin.caret)
    if (this.text === next) return next
    const at = fileOffset(next, origin.caret)
    const last = this.done.at(-1)
    let change = replacement(this.text, next, at)
    if (!this.separate && last && join(last, change, origin, time)) {
      this.done.pop()
      change = replacement(apply(this.text, last, 'undo'), next, at)
    }
    if (change.removed || change.inserted) this.done.push({ ...change, origin, time })
    this.separate = false
    this.undone = []
    this.text = next
    return next
  }

  /**
   * @param direction 沿编辑顺序后退或前进。
   * @param nativeText 排版编辑器已恢复的内容，只接受对应的历史记录。
   * @returns 恢复后的原件与光标，无法继续时不返回记录。
   */
  move(direction: Direction, nativeText?: string) {
    const undo = direction === 'undo'
    const from = undo ? this.done : this.undone
    const to = undo ? this.undone : this.done
    let index = from.length - 1
    const step = from[index]
    if (!step) return
    let restored = apply(this.text, step, direction)
    while (nativeText !== undefined && editorText(restored) !== nativeText) {
      const earlier = from[--index]
      if (!earlier || !('group' in earlier.origin)) return
      restored = apply(restored, earlier, direction)
    }
    const change = index === from.length - 1 ? step : {
      ...step, ...(undo ? replacement(restored, this.text) : replacement(this.text, restored)),
    }
    from.length = index
    this.text = restored
    to.push(change)
    this.separate = true
    const end = change.start + (undo ? change.removed : change.inserted).length
    return { text: this.text, caret: editorText(this.text.slice(0, end)).length }
  }
}
