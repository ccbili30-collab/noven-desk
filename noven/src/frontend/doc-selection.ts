/** Connect the mounted formatted editor to the manuscript's source positions and history. */
import { useImperativeHandle, useRef, type Ref } from 'react'
import { redoDepth, undoDepth } from 'prosemirror-history'
import { TextSelection } from 'prosemirror-state'
import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { replacement } from './canvas/document-text.ts'
import type { documentSchema } from './doc-image-block.ts'
import type { FormattedHistory, RichEdit } from './canvas/document-history.ts'

type Editor = typeof documentSchema.BlockNoteEditor
type Change = Parameters<Parameters<Editor['onChange']>[0]>[1]

// Keep source offsets but exclude image captions, link destinations and formatting marks.
function visibleText(source: string) {
  const pieces: string[] = []
  let end = 0
  function visit(node: Nodes) {
    if ('children' in node) return node.children.forEach(visit)
    if (node.type !== 'text' && node.type !== 'code' && node.type !== 'inlineCode') return
    const start = node.position?.start.offset, stop = node.position?.end.offset
    if (start === undefined || stop === undefined) return
    const region = source.slice(start, stop)
    const at = node.type === 'text' ? 0 : region.indexOf(node.value)
    if (at < 0) return
    const shown = node.type === 'text' ? region : node.value
    pieces.push('\0'.repeat(start + at - end), shown)
    end = start + at + shown.length
  }
  visit(fromMarkdown(source))
  return pieces.join('')
}

/** Map a witnessed source span to the visible letters, skipping hidden markup and image captions.
 * @param editor Editor containing this version.
 * @param text Source for the displayed blocks.
 * @param span Half-open character offsets in the source.
 * @returns Matching text runs in document order, or no runs for invisible syntax.
 */
export function formattedRuns(editor: Editor, text: string, span: readonly [number, number]) {
  const visible = visibleText(text)
  const prose = visible.replace(/\n/g, ' ')
  const [left, right] = span
  const runs: { from: number; to: number }[] = []
  // Markdown separators have no text node. Keep the caret at the adjacent block boundary.
  const blank = left===right && !text.slice(text.lastIndexOf('\n',left-1)+1,
    text.indexOf('\n',left)<0?text.length:text.indexOf('\n',left)).trim()
  let edge:number|undefined
  let start = 0
  editor.prosemirrorState.doc.descendants((node, pos) => {
    if (!node.text || start > right) return
    const exact = visible.indexOf(node.text, start)
    const soft = prose.indexOf(node.text, start)
    const source = soft < 0 ? exact : exact < 0 ? soft : Math.min(soft, exact)
    if (source < 0) return
    start = source + node.text.length
    if (blank) edge=source>left?pos:pos+node.text.length
    const from = Math.max(source, left), to = Math.min(start, right)
    if (from < to || (left === right && from === to && !runs.length))
      runs.push({ from: pos + from - source, to: pos + to - source })
  })
  if (!runs.length && edge!==undefined) runs.push({from:edge,to:edge})
  return runs
}

// Only a repeated insertion or deletion admits several equally valid positions.
function ambiguous(before: string, after: string) {
  const edit = replacement(before, after)
  return edit.start > 0 && !(edit.removed && edit.inserted) &&
    (edit.removed || edit.inserted).at(-1) === before[edit.start - 1]
}

// Walk in document order. Looking for a line by its text alone confuses identical paragraphs.
function offset(editor: Editor, text: string, position: number, toSource: boolean) {
  const visible = visibleText(text)
  let start = 0, found: number | undefined
  editor.prosemirrorState.doc.descendants((node, pos) => {
    if (found !== undefined) return false
    if (!node.text) return
    const source = visible.indexOf(node.text, start)
    if (source < 0) return
    start = source + node.text.length
    const distance = position - (toSource ? pos : source)
    if (distance >= 0 && distance <= node.text.length) found = (toSource ? source : pos) + distance
  })
  return found
}

/**
 * @param editor 当前排版编辑器。
 * @param markdown 对应的原文。
 * @param editable 是否可以在排版视图无损编辑。
 * @param ref 供文稿处理当前视图的撤销与光标。
 * @returns 本次排版修改的分组与必要的原文位置。
 */
export function useFormattedHistory(editor: Editor, markdown: string, editable: boolean, ref: Ref<FormattedHistory>) {
  const group = useRef({ depth: 0 })
  useImperativeHandle(ref, () => ({
    move(direction) {
      if (editable && editor[direction]()) return 'handled'
      const state = editor.prosemirrorState
      return undoDepth(state) || redoDepth(state) ? 'reset' : 'empty'
    },
    focus(caret) {
      if (!editable) return false
      const position = offset(editor, markdown, caret, false)
      // Hidden markup has no insertion point. Never send continued typing to the title.
      if (position === undefined && markdown.trim()) return false
      if (position !== undefined) editor.transact(tr => {
        tr.setSelection(TextSelection.create(tr.doc, position)).scrollIntoView()
      })
      editor.focus()
      return true
    },
  }), [editor, editable, markdown])

  return (text: string, change: Change): RichEdit => {
    const state = editor.prosemirrorState
    const depth: number = undoDepth(state)
    if (depth !== group.current.depth) group.current = { depth }
    const action = change.getChanges()[0]?.source.type
    const caret = ambiguous(markdown, text) ? offset(editor, text, state.selection.head, true) : undefined
    return { group: group.current, caret, ...(action === 'undo' || action === 'redo' ? { action } : {}) }
  }
}
