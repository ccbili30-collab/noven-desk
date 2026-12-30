import { useEffect, useState } from 'react'
import { glyph, Button } from '../ui/primitives.tsx'
import { inTrialWindow } from '../window-preview.ts'
import { client } from './api.ts'
import { labels as l } from './locales.ts'
import './preview-tools.css'

function replaceStyle() {
  const previous = document.querySelector<HTMLLinkElement>('link[href^="/studio.css"]')
  if (!previous) return
  const next = document.createElement('link')
  next.rel = 'stylesheet'
  next.href = '/studio.css?revision=' + Date.now()
  next.onload = () => previous.remove()
  next.onerror = () => next.remove()
  previous.after(next)
}

/** Loaded only by managed development previews. Selection sends no text or automatic instructions. */
export default function PreviewTools() {
  if (document.documentElement.hasAttribute('data-initial-preview')) {
    return (
      <aside className="nv-preview-tools">
        <span>{l.initial}</span>
        <Button size="sm" variant="outline" onClick={() => window.close()}>
          {l.closeComparison}
        </Button>
      </aside>
    )
  }
  return <LivePreview />
}

function LivePreview() {
  const windowed = inTrialWindow()
  const [selecting, select] = useState(false)
  const [notice, show] = useState('')
  const [ready, built] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const stream = new EventSource('/api/events')
    stream.onmessage = (e) => {
      const channel = JSON.parse(e.data)
      if (typeof channel !== 'string' || !channel.startsWith('preview-')) return
      setFailed(channel === 'preview-error')
      switch (channel) {
        case 'preview-style':
          replaceStyle()
          show(l.appliedStyle)
          break
        case 'preview-built':
          built(true)
          show('')
          break
        case 'preview-error':
          // The last successful update might not have been opened yet.
          show('')
          break
        case 'preview-unchanged':
          show('')
          break
      }
    }
    return () => stream.close()
  }, [])
  useEffect(() => {
    if (!selecting) return
    const shell = document.documentElement
    shell.dataset.inspecting = ''
    let current: Element | null = null
    const target = (e: Event) =>
      e.target instanceof Element && !e.target.closest('.nv-preview-tools')
        ? e.target.closest('[data-nv-location]')
        : null
    const move = (e: Event) => {
      current?.removeAttribute('data-nv-pointing')
      current = target(e)
      current?.setAttribute('data-nv-pointing', '')
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        select(false)
      }
    }
    const capture = (e: Event) => {
      const node = target(e)
      if (!node) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const location = node.getAttribute('data-nv-location')
      if (e.type !== 'click' || !location) return
      select(false)
      void client('')<{ ok: boolean }>({ op: 'point', location }).then(
        ({ ok }) =>
          show(ok ? l.pointed + ' · ' + location.split('/').at(-1)!.split(':').slice(0, 2).join(':') : l.pointFailed),
        () => show(l.pointFailed),
      )
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerdown', capture, true)
    window.addEventListener('click', capture, true)
    return () => {
      current?.removeAttribute('data-nv-pointing')
      delete shell.dataset.inspecting
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerdown', capture, true)
      window.removeEventListener('click', capture, true)
    }
  }, [selecting])
  if (windowed && !failed && !notice && !ready) return null
  return (
    <aside className="nv-preview-tools">
      {!windowed && <Button
        size="sm"
        aria-pressed={selecting}
        variant={selecting ? 'accent' : 'ghost'}
        icon={glyph('aim', 15)}
        onClick={() => {
          select(!selecting)
          show('')
        }}
      >
        {selecting ? l.cancelPoint : l.selectElement}
      </Button>}
      {!windowed && !selecting && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => window.open('/?compare=initial', '_blank', 'noopener,noreferrer')}
        >
          {l.compare}
        </Button>
      )}
      {(failed || notice) && <span role="status">{notice || l.compileError}</span>}
      {ready && !failed && (
        <Button variant="primary" size="sm" onClick={() => window.location.reload()}>
          {l.useBuild}
        </Button>
      )}
    </aside>
  )
}
