import { useLayoutEffect, useMemo, type RefObject } from 'react'
import type { FocusOverlay } from '../canvas.tsx'
import { duration, easing, motionPreference } from '../../controls/motion/timing.ts'
import { fitBox, frameBox, layer, transfer, type Box } from '../../controls/motion/transfer.ts'

type Paper = { id: string; key: string | undefined; path: string }
type Face = { box: Box; title: Box; label: string }

/** A portal and its original can be visible together. Fold only into the item that was opened. */
function sticker(frame: HTMLIFrameElement, paper: Paper) {
  const node = frame.contentDocument?.querySelector<HTMLElement>('.sticker[data-id="' + CSS.escape(paper.id) + '"]')
  if (!node?.offsetWidth || node.dataset.ekey !== paper.key) return
  const box = frameBox(frame, node)
  const host = frame.getBoundingClientRect()
  if (box.top >= host.bottom || box.top + box.height <= host.top || !node.checkVisibility({visibilityProperty:true})) return
  const title = node.querySelector<HTMLElement>('.st-title')
  return { box, title: title?.offsetWidth ? frameBox(frame, title) : box, label: title?.textContent ?? '' }
}

function sheet(panel: HTMLElement): Face {
  const name = panel.querySelector<HTMLElement>('.nv-sp-focus-title')
  return { box:panel.getBoundingClientRect(), title:(name ?? panel).getBoundingClientRect(), label:name?.textContent ?? '' }
}

function bounds(box: Box) {
  return {left:box.left+'px', top:box.top+'px', width:box.width+'px', height:box.height+'px'}
}

/** Grow the paper, never the letterforms. The live editor keeps its full size and its caret. */
function carry(from: Face, to: Face, opening?: HTMLElement) {
  const track = transfer()
  const ms = opening ? duration.expand : duration.settle
  const card = layer('nv-sticker-paper', to.box)
  const heading = layer('nv-sticker-caption', from.title)
  heading.textContent = from.label
  const finish = fitBox(to.title, from.title, false)
  const x = to.title.left - from.title.left
  const y = to.title.top - from.title.top + (to.title.height - from.title.height) / 2
  const end = from.label && to.label ? `translate(${x}px,${y}px)` : finish
  track.cleanup(() => { card.remove(); heading.remove() })
  track.draw(card, [
    {...bounds(from.box),opacity:1},
    {...bounds(to.box),offset:.7,opacity:1},
    {...bounds(to.box),opacity:0},
  ], ms, easing.in)
  track.draw(heading, [
    {transform:'none', opacity:1},{transform:end,opacity:1,offset:.77},{transform:end,opacity:0},
  ], ms, easing.in)
  // Editing, moving or closing early takes precedence over the visual hand-off.
  if (opening) {
    const show = [{opacity:0},{opacity:0,offset:.35},{opacity:1}]
    track.draw(opening, show, ms, 'linear')
    track.draw(opening.parentElement, [{opacity:0},{opacity:1}],ms)
    opening.addEventListener('beforeinput', track.stop, true)
    track.cleanup(() => opening.removeEventListener('beforeinput', track.stop, true))
  }
  track.endAfter(ms)
  return {
    stop: track.stop,
    locate: track.untilReady,
    current: (): Face | undefined => card.isConnected
      ? { box:card.getBoundingClientRect(), title:heading.getBoundingClientRect(), label:from.label }
      : undefined,
  }
}

/** A document starts from its own sticker or the first note field. Assistant navigation never starts a transfer. */
export function usePaperMotion(frame: RefObject<HTMLIFrameElement>, root: string, focus: FocusOverlay | null) {
  const path = focus?.kind === 'doc' && !focus.unavailable ? focus.path : undefined
  const active = !!focus
  const motion = useMemo(() => {
    let paper: Paper | undefined
    let flight: ReturnType<typeof carry> | undefined
    let creating: { path: string; face: Face } | undefined
    let entering = false
    function stop() {
      flight?.stop()
      flight = undefined
      paper = undefined
      creating = undefined
      entering = false
    }
    return {
      stop,
      begin(id: string, path: string) {
        stop()
        if (!frame.current || motionPreference().matches || document.hidden) return
        const node = frame.current.contentDocument?.querySelector<HTMLElement>('.sticker[data-id="' + CSS.escape(id) + '"]')
        if (!node) return
        paper = { id, key:node.dataset.ekey, path }
        entering = true
      },
      draft(path: string) {
        stop()
        if (motionPreference().matches || document.hidden) return
        const field = frame.current?.parentElement?.querySelector<HTMLElement>('.nv-create-item .nv-desk-name')
        const input = field?.querySelector('input')
        if (!input || !field?.offsetWidth) return
        creating = {path,face:{ box:field.getBoundingClientRect(), title:input.getBoundingClientRect(), label:input.value }}
        entering = true
      },
      open(path: string | undefined, active: boolean) {
        if (!entering) {
          // Entering from the tree can interrupt a fold even when reopening the very same file.
          if (active && (!paper || paper.path !== path)) stop()
          return
        }
        entering = false
        const host = frame.current
        const panel = host?.parentElement?.querySelector<HTMLElement>('.nv-sp-focus-panel')
        if (!host || !panel || !path || motionPreference().matches) return stop()
        if (creating && creating.path === path) {
          flight = carry(creating.face, sheet(panel), panel)
          creating = undefined
          // The new original becomes visible after the first workspace refresh.
          flight.locate(() => {
            const items = host.contentDocument?.querySelectorAll<HTMLElement>('.sticker[data-path="' + CSS.escape(path) + '"]')
            const node = items?.length === 1 && items.item(0)
            if (!node || !node.dataset.id) return false
            paper = {path, id:node.dataset.id, key:node.dataset.ekey}
            return true
          })
          return
        }
        if (!paper || paper.path !== path) return stop()
        const start = sticker(host, paper)
        if (start) flight = carry(start, sheet(panel), panel)
      },
      close(path: string | undefined) {
        const host = frame.current
        const panel = host?.parentElement?.querySelector<HTMLElement>('.nv-sp-focus-panel')
        if (!host || !panel || !paper || paper.path !== path || motionPreference().matches) return stop()
        const end = sticker(host, paper)
        const start = flight?.current() ?? sheet(panel)
        stop()
        if (end) flight = carry(start, end)
      },
    }
  }, [frame, root])
  useLayoutEffect(() => () => motion.stop(), [motion])
  useLayoutEffect(() => { motion.open(path, active) }, [motion, path, active])
  return motion
}
