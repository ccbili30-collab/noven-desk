/** 同一原件的「阅读」和「原文」共用撤销。输入焦点以外的操作仍交给各自的控件。 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { type Direction, DocumentHistory, type FormattedHistory, type RichEdit, type SourceEdit } from './document-history.ts'
import { editorText, fileText } from './document-text.ts'

interface Options {
  readonly id: string
  readonly copy: number
  readonly raw: string | undefined
  readonly markdown: boolean
  readonly source: boolean
  readonly composing: boolean
  readonly stage: (text: string) => void
}

function manuscript(target: EventTarget | null) {
  return target instanceof Element && (target.matches('.nv-doc-bn') || target.closest('.bn-editor, textarea.nv-fp-code-area'))
}

/**
 * @param options 原件、视图、输入状态和草稿写入方法。
 * @returns 当前文稿使用的编辑操作，换稿或外部内容替换后重新起算。
 */
export function useDocumentEdits({ id, copy, raw, markdown, source, composing, stage }: Options) {
  const panel = useRef<HTMLDivElement>(null)
  const localHistory = useRef<FormattedHistory>(null)
  const [revision, setRevision] = useState(0)
  const scope = useRef<{ id: string; copy: number; history: DocumentHistory }>()
  const restoreCaret = useRef<number>()
  useLayoutEffect(() => {
    const active = scope.current
    if (!active || active.id !== id || active.copy !== copy || active.history.text !== raw) {
      // A bulk replacement, a typed edit and a change of view share one undo history.
      // The field normalizes carriage returns, so keep the exact original outside it.
      scope.current = raw !== undefined
        ? { id, copy, history: new DocumentHistory(raw) } : undefined
      if (active) setRevision(n => n + 1)
    }
    const caret = restoreCaret.current
    restoreCaret.current = undefined
    if (caret === undefined) return
    const field = panel.current?.querySelector('textarea.nv-fp-code-area')
    if (field instanceof HTMLTextAreaElement) {
      field.focus({ preventScroll: true })
      field.setSelectionRange(caret, caret)
    } else {
      // A protected document may change editability and replace its typing surface on this render.
      const page = panel.current?.querySelector<HTMLElement>('.nv-doc-bn')
      const trigger = document.activeElement
      queueMicrotask(() => {
        if (!page?.isConnected || scope.current?.history.text !== raw) return
        if (document.activeElement !== trigger && document.activeElement !== document.body) return
        if (!localHistory.current?.focus(caret)) page.focus({ preventScroll: true })
      })
    }
  }, [id, copy, raw, markdown, revision])
  useLayoutEffect(() => {
    if (source || !markdown) scope.current?.history.split()
  }, [source, markdown, composing])

  const change = (value: string, origin?: RichEdit | SourceEdit) => {
    if (raw === undefined) return
    const history = scope.current?.history
    const next = history && origin ? history.edit(value, origin) : fileText(raw, value, origin?.caret)
    if (origin && 'group' in origin && origin.action && editorText(next) !== value) setRevision(n => n + 1)
    if (next !== raw) stage(next)
  }

  function move(direction: Direction) {
    // Leave live block selections, composition and dragging to the formatted editor.
    const native = localHistory.current?.move(direction)
    if (native === 'handled') return
    const target = scope.current?.history.move(direction)
    if (!target) return
    restoreCaret.current = target.caret
    // After crossing a view boundary a local redo must not skip a source edit.
    if (native === 'reset') setRevision(n => n + 1)
    stage(target.text)
  }

  useLayoutEffect(() => {
    const node = panel.current
    if (!scope.current || !node) return
    const menu = (event: InputEvent) => {
      if (!manuscript(event.target) || composing || event.isComposing || !event.cancelable) return
      // A native multiline insertion can rebuild the whole field for each newline.
      // Replace the selection once. Keep ordinary typing and composition native.
      if ((event.inputType === 'insertText' || event.inputType === 'insertFromPaste') &&
          !event.defaultPrevented && event.target instanceof HTMLTextAreaElement && !event.target.readOnly) {
        const field = event.target
        const value = event.data
        if (!value || value.length < 128) return
        let lines = 0
        for (let i=value.indexOf('\n'); i>=0 && lines<128; i=value.indexOf('\n',i+1)) lines++
        if (lines < 128) return
        event.preventDefault()
        field.setRangeText(value.replace(/\r\n?/g,'\n'), field.selectionStart, field.selectionEnd, 'end')
        change(field.value, { caret:field.selectionEnd, input:'insertFromPaste' })
        if (field.selectionEnd === field.value.length) field.scrollTop = field.scrollHeight
        return
      }
      if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return
      event.preventDefault()
      event.stopPropagation()
      move(event.inputType === 'historyUndo' ? 'undo' : 'redo')
    }
    node.addEventListener('beforeinput', menu, true)
    return () => node.removeEventListener('beforeinput', menu, true)
  })

  function key(event: KeyboardEvent) {
    if (!scope.current || composing || event.nativeEvent.isComposing || event.defaultPrevented || event.altKey) return
    if (!(event.metaKey || event.ctrlKey)) return
    const name = event.key.toLowerCase()
    if (name !== 'z' && name !== 'y') return
    const target = event.target
    if (!manuscript(target) && !(target instanceof Element && target.closest('button[data-action=source], button[data-action=preview]'))) return
    event.preventDefault()
    event.stopPropagation()
    move(name === 'z' && !event.shiftKey ? 'undo' : 'redo')
  }

  return { panel, key, change, localHistory, revision }
}
