/**
 * 文稿富编辑器 —— BlockNote 底座（MPL-2.0）。界面所见即所得：选中加格式、
 * 斜杠插入、块拖拽；markdown 只是硬盘格式，打开时解析成块、存盘时序列化回 md。
 * 左侧标题树由块的 heading 实时生成，点条目跳到对应标题。
 */
import { TextSelection } from 'prosemirror-state'
import {useEditorPosition} from './canvas/editor-position.ts'
import { type ReactNode, type Ref, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { manuscriptWriter } from './doc-list-style.ts'
import { useFormattedHistory } from './doc-selection.ts'
import type { FormattedHistory, RichEdit } from './canvas/document-history.ts'
import type { DefaultInlineContentSchema, DefaultStyleSchema } from '@blocknote/core'
import { zh } from '@blocknote/core/locales'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView as MantineView } from '@blocknote/mantine'
import { Button } from './ui/primitives.tsx'
import { wordCount } from './editor.tsx'
import { documentSchema as schema } from './doc-image-block.ts'
import { imageDestination } from './doc-image-width.ts'
import { useDocumentProtocols } from './document-protocols.ts'
import { injectLazyStyle } from './style.ts'
import { BLOCKNOTE_CSS } from './doc-blocknote-css.ts'
import { useNovenColorScheme } from './editor-theme.ts'

injectLazyStyle('blocknote', BLOCKNOTE_CSS)

export {
  bindNovenEditorTheme,
  readNovenColorScheme,
  subscribeNovenColorScheme,
  useNovenColorScheme,
  type NovenColorScheme,
} from './editor-theme.ts'

/** 右缘刻度：标题在全文中的相对位置（0..1，按可滚动高度归一）。 */
export interface OutlineMark {
  readonly id: string
  readonly top: number
}

/** 标题树的一项：块 id、层级与文字。 */
export interface OutlineItem {
  readonly id: string
  readonly level: number
  readonly text: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** 从行内内容里取纯文字（文本/链接/提及等容器的递归）。 */
function inlineText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const item of content) {
    if (!isRecord(item)) continue
    if (typeof item['text'] === 'string') text += item['text']
    else if (item['content'] !== undefined) text += inlineText(item['content'])
  }
  return text
}

/** 文档全部块的平面文字（含递归子块），供实时字数统计。 */
function plainTextOf(blocks: readonly Block[]): string {
  let text = ''
  for (const block of blocks) {
    text += `${inlineText(block.content)}\n`
    text += plainTextOf(block.children)
  }
  return text
}

/** 扫描文档块，产出标题树（只认 heading 块）。 */
function outlineOf(blocks: readonly Block[]): OutlineItem[] {
  const items: OutlineItem[] = []
  for (const block of blocks) {
    if (block.type !== 'heading') continue
    const props: unknown = block.props
    const rawLevel = isRecord(props) ? props['level'] : undefined
    const level = Number(rawLevel) >= 1 && Number(rawLevel) <= 6 ? Number(rawLevel) : 1
    const text = inlineText(block.content).trim()
    if (text !== '') items.push({ id: block.id, level, text })
  }
  return items
}

type Block = typeof schema.Block
type TextEditor = typeof schema.BlockNoteEditor
const BlockNoteView = MantineView<typeof schema.blockSchema, DefaultInlineContentSchema, DefaultStyleSchema>

/** @param editor Isolated or author-owned manuscript editor. @param markdown Full source to install without an undo step.
 * @param startWriting Open a newly titled note on the first blank body line. */
export function loadText(editor: TextEditor, markdown: string, startWriting = false) {
  const blocks = editor.tryParseMarkdownToBlocks(markdown)
  // 载入的是撤销的起点。把载入记成输入，会让空白初始页覆盖原稿。
  editor.transact(tr => {
    tr.setMeta('addToHistory', false)
    const paragraph = { type: 'paragraph' } as const
    const newNote = startWriting && blocks.length === 1 && blocks[0]?.type === 'heading'
    editor.replaceBlocks(editor.document, newNote ? [...blocks, paragraph] : blocks.length ? blocks : [paragraph])
  })
  // A replacement may leave a trailing image selected. Its toolbar would cover the first sentence.
  const first = editor.document[0]
  if (first && Array.isArray(first.content)) editor.setTextCursorPosition(first.id, 'start')
}

function writeText(editor: TextEditor) {
  // The exporter's detached media elements still fetch their src. Only the visible
  // viewer may resolve file addresses. Substitute inert URLs just for serialization.
  const destinations: string[] = []
  let prefix = ''
  function substitute<T extends Block & { props: { url: string } }>(block: T, children: Block[]): T {
    if (!prefix) prefix = 'data:,noven-' + crypto.randomUUID() + '-'
    // 只替换导出器里的真实媒体，正文和代码示例中的图片语法原样保留。
    const destination = block.type === 'image' ? imageDestination(block.props.url, block.props.widthPercent) : block.props.url
    const url = prefix + destinations.push(destination)
    // 隐藏预览只影响当前视图，保存时仍然是一张插图。
    const props = block.type === 'image' ? { ...block.props, url, showPreview: true } : { ...block.props, url }
    return { ...block, children, props }
  }
  function forExport(blocks: readonly Block[]): Block[] {
    return blocks.map(block => {
      const children = block.children.length ? forExport(block.children) : block.children
      if (block.type === 'image' || block.type === 'video' || block.type === 'audio' || block.type === 'file') {
        return substitute(block, children)
      }
      return children === block.children ? block : { ...block, children }
    })
  }
  const text = editor.blocksToMarkdownLossy(forExport(editor.document))
  return !prefix ? text : text.replace(new RegExp(prefix + '([0-9]+)', 'g'), (raw, index) => destinations[Number(index) - 1] ?? raw)
}

function body(text: string) {
  let end = text.length
  while (end && text[end - 1] === '\n') end--
  return text.slice(0, end)
}

/**
 * [设计意图] 文稿可以来自任意工具。块编辑器若不能原样还原磁盘文本，就只能用它读，
 * 编辑原文仍保留全部内容。空行、文首标记和原有行尾由文稿与统一草稿层分别保留。
 * 只有输入才产生草稿，载入、缩放、预览与切换不会保存。目录只定位自己的滚动容器。
 * @returns The writing surface with a local outline and live word count.
 */
export function BlockNoteDocEditor({ markdown, positionKey, begin, file, onDraft, localHistory, revision, t, status }: {
  readonly positionKey?: string|undefined
  readonly begin?: { current: boolean }
  readonly status?: ReactNode
  readonly markdown: string
  readonly file?: { readonly session: import('noven-ledger/document-client').DocumentOwner; readonly path: string }
  readonly onDraft: (value: string, edit: RichEdit) => void
  readonly revision: number
  readonly localHistory: Ref<FormattedHistory>
  readonly t: import('./locales.ts').ShellT
}) {
  const colorScheme = useNovenColorScheme()
  const protocols = useDocumentProtocols(file)
  const editor = useCreateBlockNote({ schema, dictionary: zh, links: protocols.links, resolveFileUrl: protocols.resolveFileUrl }, [revision])
  const scroller = useRef<HTMLDivElement>(null)
  const initial = useRef<string | undefined>(undefined)
  useLayoutEffect(() => { initial.current = undefined }, [editor])
  const writer = useRef<ReturnType<typeof manuscriptWriter>>(undefined)
  const [editable, setEditable] = useState(false)
  const edit = useFormattedHistory(editor, markdown, editable, localHistory)
  const [items, setItems] = useState<readonly OutlineItem[]>([])
  const [marks, setMarks] = useState<OutlineMark[]>([])
  const [active, setActive] = useState('')
  const [count, setCount] = useState(0)
  const [zoom, setZoom] = useState(1)
  const refresh = useCallback(() => {
    setItems(outlineOf(editor.document))
    setCount(wordCount(plainTextOf(editor.document)))
  }, [editor])
  useLayoutEffect(() => {
    if (initial.current === markdown) return
    initial.current = undefined
    loadText(editor, markdown, begin?.current)
    writer.current = manuscriptWriter(body(markdown), body(writeText(editor)))
    setEditable(!!writer.current)
    initial.current = markdown
    refresh()
  }, [editor, markdown, refresh, begin])
  const location=useMemo(()=>({
    read:()=>{
      const {doc,selection}=editor.prosemirrorState
      return {size:doc.content.size,from:selection.anchor,to:selection.head}
    },
    restore:({from,to}:{from:number;to:number})=>{
      const {doc}=editor.prosemirrorState
      if(!doc.resolve(from).parent.inlineContent||!doc.resolve(to).parent.inlineContent)return
      editor.transact(tr=>{tr.setSelection(TextSelection.create(tr.doc,from,to));tr.setMeta('addToHistory',false)})
      if(begin)begin.current=false
    }
  }),[editor,begin])
  useEditorPosition(scroller,positionKey,location)
  useEffect(() => {
    if (!editable || !begin?.current) return
    begin.current = false
    const active = document.activeElement
    if (active instanceof HTMLElement && (active.isContentEditable || active.matches('input,textarea'))) return
    const last = editor.document.at(-1)
    if (last?.type !== 'paragraph' || !Array.isArray(last.content) || last.content.length) return
    editor.setTextCursorPosition(last.id, 'start')
    editor.focus()
  }, [editor, editable, begin])
  useEffect(() => {
    const view = scroller.current
    if (!view) return
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom(value => Math.min(2, Math.max(0.5, Math.round(value * 10 - Math.sign(event.deltaY)) / 10)))
    }
    view.addEventListener('wheel', wheel, { passive: false })
    return () => view.removeEventListener('wheel', wheel)
  }, [])
  const heading = (id: string) => scroller.current?.querySelector('.bn-block[data-id="' + CSS.escape(id) + '"]')
  useLayoutEffect(() => {
    const view = scroller.current
    if (!view || !items.length) { setMarks([]); setActive(''); return }
    const measure = () => {
      const origin = view.getBoundingClientRect().top - view.scrollTop
      const height = Math.max(1, view.scrollHeight)
      const next: OutlineMark[] = []
      for (const { id } of items) {
        const element = heading(id)
        if (element) next.push({ id, top: (element.getBoundingClientRect().top - origin) / height })
      }
      setMarks(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    if (view.firstElementChild) observer.observe(view.firstElementChild)
    return () => observer.disconnect()
  }, [items, zoom])
  const track = useCallback(() => {
    const view = scroller.current
    if (!view) return
    let selected = ''
    for (const mark of marks) {
      if (mark.top * view.scrollHeight > view.scrollTop + 72) break
      selected = mark.id
    }
    setActive(selected)
  }, [marks])
  useEffect(track, [track])
  return (
    <>
      <div className="nv-doc-paper">
        <div className="nv-doc-bn" ref={scroller} tabIndex={-1} onScroll={track}
          onMouseDownCapture={protocols.onMouseDownCapture} onClickCapture={protocols.onClickCapture}
          style={{ ['--nv-doc-zoom' as string]: String(zoom) }}>
          <BlockNoteView editor={editor} theme={colorScheme} editable={editable} onChange={(_, change) => {
            if (!editable || initial.current === undefined || !writer.current) return
            const text = writer.current(body(writeText(editor))) + initial.current.slice(body(initial.current).length)
            if (text === initial.current) return
            initial.current = text
            refresh()
            onDraft(text, edit(text, change))
          }} />
        </div>
        <div className="nv-doc-marks" aria-hidden="true">
          {marks.map(mark => <i key={mark.id} className={active === mark.id ? 'is-active' : ''} style={{ top: mark.top * 100 + '%' }} />)}
        </div>
      </div>
      <div className="nv-doc-readout">
        {!editable && <span role="note">{t('spatial.focus.protected')}</span>}
        {!!items.length && (
          <select value={active} aria-label={t('spatial.focus.outline')} onChange={event => {
            const node = heading(event.currentTarget.value)
            const view = scroller.current
            if (view && node) view.scrollTop += node.getBoundingClientRect().top - view.getBoundingClientRect().top - 12
          }}>
            <option value="">{t('spatial.focus.outline')}</option>
            {items.map(item => <option key={item.id} value={item.id}>{'\u2002'.repeat(item.level - 1) + item.text}</option>)}
          </select>
        )}
        {status}
        <span>{t('spatial.focus.wordCount').replace('{count}', String(count))}</span>
        {zoom !== 1 && <Button variant="ghost" size="sm" title={t('spatial.focus.resetZoom')} onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</Button>}
      </div>
    </>
  )
}
