import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { duration } from '../../controls/motion/timing.ts'
import { workFrames } from '../../controls/motion/work-motion.ts'
import { classifyWorkspaceFile } from 'noven-ledger/workspace-board'
import { MarkdownText } from '../../controls/markdown/MarkdownText.tsx'
import { Menu } from '../ui/primitives.tsx'
import { ActionButton,actionItem } from '../ui/Actions.tsx'
import { CodeArea } from '../ui/CodeArea.tsx'
import { markSource } from './mark-original.ts'
import type { nativeRoom } from './native-room.ts'
import { studioCopy, words } from './words.ts'

const EditingDocument = lazy(() => import('./EditingDocument.tsx').then(m => ({ default:m.EditingDocument })))

type Props = { room: ReturnType<typeof nativeRoom>; root: string }

/** Keep the resting glyph beside the indicated line. An insertion point may have text after it. */
function besideLine(area:HTMLElement, mark:Element, line:DOMRect, reading:boolean) {
  const box=area.getBoundingClientRect()
  const y=Math.max(box.top+5, Math.min(box.bottom-21, line.top+line.height/2-7))
  const block=mark.closest('.bn-block-content')
  const range=document.createRange()
  let left=line.left, right=line.right
  if(block) range.selectNodeContents(block)
  else if(mark.nextSibling instanceof Text) {
    // The code overlay may span thousands of lines. Only measure the immediate suffix.
    const text=mark.nextSibling
    range.setStart(text,0)
    range.setEnd(text,Math.min(text.length,180))
  }
  if(!range.collapsed) {
    const mid=line.top+line.height/2
    for(const part of range.getClientRects()) {
      if(part.top>mid || part.bottom<mid || part.height>line.height*1.8) continue
      left=Math.min(left,part.left)
      right=Math.max(right,part.right)
    }
  }
  if (reading && line.left-left<1 && left-box.left>=28) return {x:left-22,y}
  if (right+34<box.right && right-line.right<72) return {x:right+10,y}
  const start=block?.getBoundingClientRect().left ?? box.left
  return {x:Math.max(start-22,box.left-18),y}
}

/** A follow visit keeps the author's draft mounted. A manual change of view pauses
 * the current step and never writes a historical version to the file. */
export function WalkingPaper({ room, root }: Props) {
  const { walk } = room
  const item = useSyncExternalStore(walk.paper.subscribe, walk.paper.getSnapshot)
  const paper = item?.root === root ? item : null
  const last = useRef<string>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const showing = !!paper
  const [choice, choose] = useState<{ token: string; formatted: boolean }>()
  const [unmarked, fallback] = useState<string>()
  const manual = choice?.token === paper?.token && !!choice
  const markdown = !!paper && (classifyWorkspaceFile(paper.path) === 'markdown' || /(?:^|\/)readme$/i.test(paper.path))
  const canRender = markdown && unmarked !== paper.token
  const formatted = canRender && manual && choice.formatted
  const editing = markdown && !manual
  const [menu, openMenu] = useState(false)
  const mode = manual ? formatted ? studioCopy.formatted : studioCopy.plain : studioCopy.watchEditing
  const paint = useCallback((area: HTMLElement, marks: HTMLElement[]) => {
    const mark = marks[0]
    if (!paper || !mark || paper.phase === 'open') return () => {}
    const select = paper.phase === 'select'
    const typing = paper.phase === 'erase' || paper.phase === 'type'
    const removing = paper.phase === 'fade-out'
    const place = (initial: boolean) => {
      const before = mark.getClientRects()[0]
      if (!before) return
      const box = area.getBoundingClientRect()
      const y = before.top - box.top
      if (y < 12 || y > area.clientHeight - before.height - 36)
        area.scrollTop += y - area.clientHeight * 0.35
      const rects = marks.flatMap(el => Array.from(el.getClientRects()))
      const first = rects[0], last = rects.filter(r => r.bottom <= box.bottom && r.top >= box.top).at(-1) ?? first
      if (!first || !last) return
      const head = { x:first.left, y:first.bottom - 1 }
      const end = { x:last.right, y:last.bottom - 1 }
      const at = paper.phase==='changed' || paper.phase==='read'
        ? besideLine(area, paper.reading?mark:marks.at(-1)??mark, paper.reading?first:last, paper.reading)
        : typing || removing ? end : head
      if (initial) walk.point(at, select ? end : undefined, paper.still || typing || removing)
      else walk.realign(select ? end : at)
    }
    place(true)
    const unbind=walk.bind(paper.token,()=>place(false))
    const motions = marks.map(node => {
      if (paper.still) return
      if (select) return workFrames(node, [{backgroundSize:'0% 100%'}, {backgroundSize:'100% 100%'}],
        {delay:duration.switch, duration:duration.place,fill:'both'})
      if (removing || paper.phase === 'fade-in')
        return workFrames(node, [{opacity:0},{opacity:1}], {
          direction:removing?'reverse':'normal', duration:removing?duration.scene:duration.dissolve,fill:'both'
        })
    })
    let width = area.clientWidth, height = area.clientHeight
    const resize = new ResizeObserver(() => {
      if (width === area.clientWidth && height === area.clientHeight) return
      width = area.clientWidth
      height = area.clientHeight
      place(false)
    })
    resize.observe(area)
    return () => { unbind(); resize.disconnect(); for (const motion of motions) motion?.cancel() }
  },[paper,walk])
  useLayoutEffect(() => {
    const workspace = body.current?.closest('.nv-workspace')
    if (!showing || !workspace) return
    const rooms = workspace.querySelectorAll<HTMLElement>(':scope > .nv-room:not([inert])')
    for (const room of rooms) room.inert = true
    return () => { for (const room of rooms) room.inert = false }
  }, [showing])
  useLayoutEffect(() => {
    if (editing) return
    const article = body.current?.querySelector<HTMLElement>('.nv-walk-article')
    if (article && paper) {
      last.current = undefined
      const marked = article.querySelector<HTMLElement>('[data-passage]')
      if (paper.phase === 'open') return
      if (!marked) {
        fallback(paper.token)
        return
      }
      const align = (initial: boolean) => {
        const rect = marked.getClientRects()[0]
        if (!rect) return
        article.scrollTop += rect.top - article.getBoundingClientRect().top - article.clientHeight * 0.3
        const first = marked.getClientRects()[0]
        if (!first) return
        const at = { x: first.left, y: first.bottom - 1 }
        if (!initial) walk.realign(at)
        else if (!manual) walk.point(at, undefined, paper.still)
      }
      align(true)
      if (manual) return
      const resize = new ResizeObserver(() => align(false))
      resize.observe(article)
      return () => resize.disconnect()
    }
    const field = body.current?.querySelector('textarea')
    if (!field || !paper) {
      last.current = undefined
      return
    }
    const ink = markSource(field, [paper.span], () => {
      if (paper.phase === 'open') return
      ink.go(true)
      place(false)
    })
    ink.go(last.current === paper.fileId)
    last.current = paper.fileId
    const mark = ink.layer.querySelector('mark')
    const select = paper.phase === 'select'
    const spelling = paper.phase === 'erase' || paper.phase === 'type'
    const erasing = paper.phase === 'fade-out'
    const revealing = paper.phase === 'fade-in'
    function place(initial: boolean) {
      if (!mark || !field || !paper) return
      const rects = Array.from(mark.getClientRects())
      const first = rects.find(r => r.width > 0) ?? rects[0]
      if (!first) return
      const line = parseFloat(getComputedStyle(field).lineHeight)
      const top = first.top - ink.layer.getBoundingClientRect().top + ink.layer.scrollTop
      ink.layer.style.setProperty('--nv-walk-line', top - (line - first.height) / 2 + 'px')
      const caret = spelling || (paper.phase === 'changed' && rects.length === 1)
      const last = rects.at(-1) ?? first
      const head = { x: first.left, y: first.bottom - 1 }
      const end = last.bottom <= field.getBoundingClientRect().bottom
        ? { x: last.right, y: last.bottom - 1 } : { x: first.right, y: head.y }
      const at = paper.phase==='changed' || paper.phase==='read'
        ? besideLine(field,mark,caret && last.bottom<=field.getBoundingClientRect().bottom?last:first,paper.reading)
        : caret || erasing ? end : head
      if (!initial) walk.realign(select ? end : at)
      else if (!manual) walk.point(at, select ? end : undefined, paper.still || spelling || erasing)
    }
    if (!mark || paper.phase === 'open') return ink.clear
    place(true)
    const unbind=walk.bind(paper.token,()=>{ink.go(true);place(false)})
    const motion =
      !paper.still && select
        ? workFrames(mark, [{ backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%' }], {
            delay: duration.switch,
            duration: duration.place,
            fill: 'both'
          })
        : erasing || revealing
          ? workFrames(
              mark,
              mark.textContent
                ? [
                    { backgroundColor: 'var(--nv-surface)' },
                    { backgroundColor: 'color-mix(in srgb, var(--nv-accent) 20%, transparent)' }
                  ]
                : [{ opacity: 0 }, { opacity: 1 }],
              {
                direction: erasing ? 'reverse' : 'normal',
                duration: erasing ? duration.scene : duration.dissolve,
                fill: 'both'
              }
            )
          : undefined
    return () => {
      unbind()
      motion?.cancel()
      ink.clear()
    }
  }, [paper, walk, formatted, manual, editing])
  if (!paper) return null
  const folder = paper.path.slice(0, paper.path.lastIndexOf('/') + 1)
  return (
    <div className="nv-sp-focus-bg nv-walking-paper">
      <div
        className="nv-sp-focus-panel"
        data-walk-file={paper.path}
        data-phase={paper.phase} data-walk-view={manual ? formatted ? 'reading' : 'source' : 'editing'}
      >
        <div className="nv-sp-focus-head">
          <span className="nv-sp-focus-title" title={paper.path}>
            {folder && <small>{folder.replaceAll('/', ' / ')}</small>}
            <span>{paper.title}</span>
          </span>
          <div className="nv-sp-focus-actions">
            <small title={words.readOnly}>
              {paper.reconstructed && studioCopy.checkedRange + ' · '}
              {studioCopy.line.replace('{n}', String(paper.line))}
            </small>
            {markdown && <Menu open={menu} compact portal autoFocus align="end" onClose={() => openMenu(false)}
              anchor={<ActionButton action="fold" label={mode} caption={mode} trailing aria-expanded={menu} aria-haspopup="menu"
                onClick={() => openMenu(!menu)} />}
              items={[actionItem('preview',{label:studioCopy.formatted,disabled:!canRender}),
                actionItem('source',{label:studioCopy.plain})]}
              onSelect={id => { openMenu(false); walk.pause(); choose({ token:paper.token, formatted:id==='preview' }) }} />}
            <ActionButton action="openSource" label={studioCopy.editHere} title={studioCopy.editHere} caption={studioCopy.editHere}
              onClick={() => room.takePaper('edit')} />
            <ActionButton action="close" label={studioCopy.inFolder} onClick={() => room.takePaper('desk')} />
          </div>
        </div>
        <div
          className="nv-sp-focus-body"
          ref={body}
          onWheel={walk.pause}
          onPointerDown={walk.pause}
          onKeyDown={walk.pause}
        >
          {editing
            ? <Suspense fallback={null}>
                <EditingDocument page={paper} paint={paint} />
              </Suspense>
            : formatted
            ? <article className="nv-walk-article" tabIndex={0}>
                <MarkdownText text={paper.text} span={paper.span} />
              </article>
            : <CodeArea text={paper.text} label={paper.title} lineNumbers />}
        </div>
      </div>
    </div>
  )
}
