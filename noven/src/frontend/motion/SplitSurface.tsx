import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { glyph } from '../../controls/icons/index.tsx'
import { unfoldProjectMark } from '../../controls/icons/outlines.ts'
import { bindPull, interval, paintSplit, splitDriver } from '../../controls/motion/split.ts'
import { duration, motionPreference } from '../../controls/motion/timing.ts'
import './split.css'

interface Props {
  source: ReactNode
  options: ReactNode
  preview: [ReactNode, ReactNode]
  open: boolean
  forwarded?: boolean
  enabled?: boolean
  vertical?: boolean
  activate(): void
}

/** The source stays mounted through a pull. Only the confirmed choice owns focus and events. */
export function SplitSurface({ source, options, preview, open, forwarded, enabled = true, vertical = false, activate }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const controller = useRef<ReturnType<typeof splitDriver>>()
  const [moving, setMoving] = useState(false)
  const current = useRef(activate)
  useLayoutEffect(() => { current.current = activate })
  // Read the destination icon in its own button. The folded rail has no measurable caption.
  useLayoutEffect(() => {
    if (vertical || !moving) return
    const host = root.current!
    const dest = host.querySelector<HTMLElement>('.nv-split-dest')
    const mark = host.querySelector<HTMLElement>('.nv-split-mark')
    if (!dest || !mark) return
    const align = () => host.style.setProperty('--mark-shift',
      (dest.offsetLeft + dest.offsetWidth / 2 - mark.offsetLeft - mark.offsetWidth / 2) + 'px')
    align()
    const resize = new ResizeObserver(align)
    resize.observe(host)
    return () => resize.disconnect()
  }, [vertical, moving, open])
  useLayoutEffect(() => {
    const host = root.current!
    const sheet = host.querySelector<HTMLElement>(':scope > .nv-split-skin')!
    let w = host.clientWidth, h = host.clientHeight
    const mark = host.querySelector<SVGSVGElement>('.nv-split-mark svg')
    let started = false
    const driver = splitDriver(t => {
      const busy = t > 0 && t < 1
      if (busy !== started) setMoving(started = busy)
      paintSplit(sheet, w, h, t, vertical)
      if (mark && t > 0 && t < 1) {
        const f = interval(t, .075, .66)
        mark.style.transform = 'translateX(calc(var(--mark-shift,0px) * ' + f + ')) scale(' + (1 - f * .1) + ')'
        unfoldProjectMark(mark, f, 1 - interval(t, .035, .46))
      }
      const style = host.style
      const passing = !vertical && host.hasAttribute('data-forwarded')
      const out = interval(t, .06, .38)
      const show = passing ? interval(t, .34, 1) : interval(t, .22, .61)
      style.setProperty('--origin', String(1 - out))
      style.setProperty('--opening', String(show))
      style.setProperty('--drift', (1 - show) * 12 + 'px')
      style.setProperty('--lift', (1 - out) * 4 - 4 + 'px')
    })
    controller.current = driver
    const resize = new ResizeObserver(([entry]) => {
      if (!entry) return
      w = entry.contentRect.width
      h = entry.contentRect.height
      if (driver.value) paintSplit(sheet, w, h, driver.value, vertical)
    })
    resize.observe(host)
    return () => { resize.disconnect(); driver.dispose() }
  }, [vertical])
  useLayoutEffect(() => {
    const host = root.current!
    const start = host.querySelector<HTMLElement>(':scope > .nv-split-source')!
    start.inert = open || !!forwarded && vertical
    const driver = controller.current!
    if (forwarded && vertical) driver.seek(1)
    else driver.move(open ? 1 : 0, open ? duration.expand : duration.settle)
  }, [open, forwarded, vertical])
  useLayoutEffect(() => {
    if (!enabled || forwarded) return
    const start = root.current!.querySelector<HTMLElement>(':scope > .nv-split-source')!
    const driver = controller.current!
    const button = start.querySelector('button')!
    return bindPull(button, vertical, progress => {
      if (!motionPreference().matches) driver.seek(Math.min(.999, progress))
    }, commit => {
      if (commit) current.current()
      else driver.move(0, duration.settle)
    })
  }, [forwarded, enabled, vertical])
  return <div ref={root} className="nv-split-surface" data-vertical={vertical || undefined}
    data-moving={moving || undefined} data-open={open || undefined} data-forwarded={forwarded || undefined}>
    <span className="nv-split-skin" aria-hidden="true"/>
    <div className="nv-split-source">{source}</div>
    {!vertical && <span className="nv-split-mark" aria-hidden="true">{glyph('newProject',20)}</span>}
    {open || forwarded && vertical ? options : moving && <div className="nv-split-preview" aria-hidden="true">
      {preview.map((item, i) => <span key={i}>{item}</span>)}
    </div>}
  </div>
}
