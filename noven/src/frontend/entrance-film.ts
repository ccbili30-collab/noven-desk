/**
 * Workspace entrance film overlay + crossing watcher.
 * @module noven-shell/client/entrance-film
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import type { ObservableSnapshot } from 'noven-store'
import { appearanceMediaUrl } from './appearance-media.ts'
import { useAppearance } from './appearance.tsx'
import { holdSoundtrack, releaseSoundtrack } from './soundtrack.ts'

const BLACK_MS = 120
const FADE_MS = 260
const COOLDOWN_MS = 3000
const MUSIC_FADE_MS = 1500
let lastPlayedAt = 0
let playing = false

export const entranceFilmCooling = (): boolean => Date.now() - lastPlayedAt < COOLDOWN_MS

export function playEntranceFilm(sessionId: DocumentOwner, path: string, revision: number, force = false, fileId?: string): boolean {
  if (playing || (!force && entranceFilmCooling())) return false
  playing = true
  lastPlayedAt = Date.now()
  const root = document.documentElement
  const mount = document.getElementById('root') ?? (document.body.firstElementChild instanceof HTMLElement ? document.body.firstElementChild : null)
  const host = document.createElement('div')
  host.className = 'nv-entrance'
  const video = document.createElement('video')
  video.src = appearanceMediaUrl('video-asset', sessionId, path, revision, fileId)
  video.preload = 'auto'
  video.playsInline = true
  host.append(video)
  document.body.append(host)
  mount?.classList.add('nv-crossing-press')
  root.setAttribute('data-noven-crossing', 'open')
  holdSoundtrack()
  const visible = requestAnimationFrame(() => { host.setAttribute('data-visible', '') })
  let closed = false
  const timers: number[] = []
  const cleanup = (): void => {
    closed = true
    timers.forEach(clearTimeout)
    cancelAnimationFrame(visible)
    video.onended = null; video.onerror = null; video.pause(); video.removeAttribute('src'); video.load()
    host.remove()
    mount?.classList.remove('nv-crossing-press')
    root.removeAttribute('data-noven-crossing')
    playing = false
  }
  const finish = (): void => {
    if (closed) return
    root.setAttribute('data-noven-crossing', 'close')
    host.setAttribute('data-black', '')
    releaseSoundtrack(MUSIC_FADE_MS)
    timers.push(window.setTimeout(() => { host.setAttribute('data-fading', '') }, BLACK_MS))
    timers.push(window.setTimeout(cleanup, BLACK_MS + FADE_MS))
  }
  host.addEventListener('pointerdown', finish)
  video.onended = finish
  video.onerror = finish
  video.play()?.catch(() => { video.muted = true; video.play().catch(finish) })
  return true
}

export interface EntranceFilmInjected { readonly current: ObservableSnapshot<DocumentOwner | undefined> }

export function EntranceFilmEffects({ current }: EntranceFilmInjected): null {
  const sessionId = useSyncExternalStore(current.subscribe, current.getSnapshot, current.getSnapshot)
  const view = useAppearance(sessionId)
  const seen = useRef<{ root?: string; entrance?: string | null }>({})
  useEffect(() => {
    if (sessionId === undefined || view === undefined) return
    const root = view.workspaceRoot
    const entrance = view.entrance ?? null
    const prev = seen.current
    seen.current = { ...(root === undefined ? {} : { root }), entrance }
    if (prev.root === undefined || entrance === null) return
    if ((root !== undefined && prev.root !== root) || (root === prev.root && entrance !== prev.entrance)) {
      playEntranceFilm(sessionId, entrance, view.revision, false, view.defaults.entranceFileId)
    }
  }, [sessionId, view])
  return null
}
