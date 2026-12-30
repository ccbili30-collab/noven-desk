/** The author's editor schema, with a separate document and no write path. */
import { useLayoutEffect, useRef } from 'react'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { zh } from '@blocknote/core/locales'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import { loadText, useNovenColorScheme } from '../doc-editor.tsx'
import { documentSchema as schema } from '../doc-image-block.ts'
import { formattedRuns } from '../doc-selection.ts'
import { useDocumentProtocols } from '../document-protocols.ts'
import { replacement } from '../canvas/document-text.ts'
import type { Paper } from './tree-walk.ts'

type Editor = typeof schema.BlockNoteEditor
type Run = { from: number; to: number }
type Highlight = (body: HTMLElement, marks: HTMLElement[]) => () => void

function caret() {
  const node = document.createElement('mark')
  node.dataset.passage = ''
  return node
}

// Short replacements touch one text run. Reuse its block and the surrounding images.
function advance(editor: Editor, prior: { text: string; runs: Run[] }, page: Paper) {
  if (prior.text === page.text) return prior.runs
  const last = prior.runs[0]
  if (!last || prior.runs.length !== 1 || (page.phase !== 'erase' && page.phase !== 'type')) return
  const [start, end] = page.span
  const change = replacement(prior.text, page.text, end)
  if (change.start < start || change.start + change.inserted.length !== end ||
      last.to - last.from !== end - start + change.removed.length - change.inserted.length) return
  const from = last.from + change.start - start
  if (editor.prosemirrorState.doc.textBetween(from, last.to) !== change.removed) return
  editor.transact(tr => tr.setMeta('addToHistory', false).insertText(change.inserted, from, last.to))
  return [{ from: last.from, to: last.from + end - start }]
}

/** @param props A verified manuscript version and its selection painter. @returns The live editor without author focus or save handlers. */
export function EditingDocument({ page, paint }: { page: Paper; paint: Highlight }) {
  const theme = useNovenColorScheme()
  const protocols = useDocumentProtocols({ session: { root: page.root }, path: page.path })
  const editor = useCreateBlockNote({ schema, dictionary: zh, links: protocols.links,
    resolveFileUrl: protocols.resolveFileUrl }, [page.fileId])
  const scroller = useRef<HTMLDivElement>(null)
  const prior = useRef<{ text: string; runs: Run[]; file: string; span: Paper['span'] }>(undefined)
  useLayoutEffect(() => {
    const area = scroller.current
    if (!area) return
    const old = prior.current?.file === page.fileId ? prior.current : undefined
    let runs = old && old.span[0] === page.span[0] && (old.text !== page.text || old.span[1] === page.span[1])
      ? advance(editor, old, page) : undefined
    if (!runs) {
      if (old?.text !== page.text) loadText(editor, page.text)
      runs = formattedRuns(editor, page.text, page.span)
    }
    prior.current = { text: page.text, runs, file: page.fileId, span: page.span }
    const doc = editor.prosemirrorState.doc
    const marks = DecorationSet.create(doc, runs.map(({ from, to }) => from === to
      ? Decoration.widget(from, caret, { key: 'tip' })
      : Decoration.inline(from, to, { nodeName: 'mark', 'data-passage': '' })))
    editor.prosemirrorView.setProps({ decorations: state => state.doc === doc ? marks : DecorationSet.empty })
    const marked = Array.from(area.querySelectorAll<HTMLElement>('[data-passage]'))
    return paint(area, marked)
  }, [editor, page, paint])
  return <div className="nv-fp-code-wrap nv-editing-document">
    <div className="nv-doc-paper">
      <div className="nv-doc-bn" ref={scroller} tabIndex={-1}
        onMouseDownCapture={protocols.onMouseDownCapture} onClickCapture={protocols.onClickCapture}>
        <BlockNoteView editor={editor} theme={theme} editable={false} />
      </div>
    </div>
  </div>
}
