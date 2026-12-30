/**
 * Scene client: fetch resolved scene per Session, paint frame & conversation
 * owners, and keep text readable on top of images.
 * @module noven-shell/client/appearance
 */
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { appearanceMediaUrl } from './appearance-media.ts'
import { documentQuery, type DocumentOwner } from 'noven-ledger/document-client'
import type { ObservableSnapshot } from 'noven-store'
import { acceptMetrics, currentAppearance, useAppearance } from './appearance-data.ts'
export { useAppearance, updateAppearance } from './appearance-data.ts'
import { surfaceLegibility, type AppearanceMaterial, type AssetMetrics, type SceneSurface, type SceneView } from '../appearance/model.ts'

const INK_VARS = [
  '--nv-primary-text', '--nv-secondary-text', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
  '--dsw-alias-label-caption', '--dsw-alias-label-tertiary', '--dsw-alias-menu-icon',
] as const
const SURFACE_VARS = [
  '--nv-surface', '--nv-pane', '--nv-canvas', '--nv-divider', '--nv-hover', '--nv-select',
  '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-interactive-bg-hover', '--dsw-alias-border-l3',
  '--dsw-specific-input-major', '--dsw-alias-bg-base', '--dsw-alias-bg-layer-3',
  '--dsw-alias-markdown-code-block', '--dsw-alias-markdown-code-block-banner',
  '--dsw-alias-markdown-code-segment-selected', '--dsw-alias-markdown-code-segment-unselected',
  '--dsw-alias-settings-card-fill', '--dsw-alias-bg-document-preview',
] as const

// Measurements are per scene, not per relative file name. Two projects can both
// contain a different "images/cover.png".
const metricLoads = new Map<string, Promise<AssetMetrics | undefined>>()

async function ensureMetrics(sessionId: DocumentOwner, path: string, revision: number, fileId?: string): Promise<AssetMetrics | undefined> {
  const key = JSON.stringify([sessionId, path, revision, fileId])
  const pending = metricLoads.get(key)
  if (pending !== undefined) return pending
  const task = (async () => {
    if (typeof Image === 'undefined') return undefined
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => { resolve(el) }
        el.onerror = () => { reject(new Error('image decode failed')) }
        el.src = appearanceMediaUrl('asset', sessionId, path, revision, fileId)
      })
      const c = document.createElement('canvas')
      c.width = 8; c.height = 8
      const ctx = c.getContext('2d')
      if (ctx === null) return undefined
      ctx.drawImage(img, 0, 0, 8, 8)
      const { data } = ctx.getImageData(0, 0, 8, 8)
      const cells = Array.from({ length: 64 }, (_, i) => ((data[i * 4] ?? 0) << 16) | ((data[i * 4 + 1] ?? 0) << 8) | (data[i * 4 + 2] ?? 0))
      const metrics: AssetMetrics = { cells }
      acceptMetrics(sessionId, path, revision, metrics)
      void fetch(`api/noven-appearance?${documentQuery(sessionId)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'metrics', path, cells }),
      }).catch(() => undefined)
      return metrics
    } catch { return undefined }
  })()
  metricLoads.set(key, task)
  const result = await task
  metricLoads.delete(key)
  return result
}

const NEAR_WHITE = 'var(--dsw-static-neutral-bluish-00)'
const NEAR_BLACK = 'var(--dsw-static-neutral-bluish-1000)'
const alphaOf = (base: string, pct: number): string => `color-mix(in srgb, ${base} ${String(pct)}%, transparent)`
const FOCUS_POS = { center: 'center', top: 'center top', bottom: 'center bottom', left: 'left center', right: 'right center' } as const

export function clearOwner(el: HTMLElement): void {
  for (const name of [...INK_VARS, ...SURFACE_VARS]) el.style.removeProperty(name)
  for (const prop of ['background-image', 'background-color', 'background-size', 'background-position']) el.style.removeProperty(prop)
  delete el.dataset.novenInk
  delete el.dataset.novenMaterial
  el.style.removeProperty('--nv-scene-blur')
}

export function appearanceMaterial(surface: SceneSurface, fallback?: AppearanceMaterial) {
  if (surface.kind !== 'image') return fallback
  return surface.material && surface.material !== 'auto' ? surface.material : 'frosted'
}

/** @returns The same white veil that the appearance slider displays and the corresponding ink. */
export function treatmentOf(surface: SceneSurface, metrics?: AssetMetrics) {
  const { ink, veil } = surfaceLegibility(surface, metrics)
  return { ink, veil }
}

/** @returns Image, dimmer and veil in paint order, shared by all three surface owners. */
export function canvasBackgroundStyle(sessionId: DocumentOwner, surface: SceneSurface, revision: number, metrics?: AssetMetrics) {
  if (surface.kind === 'builtin') return { backgroundImage: 'none' }
  if (surface.kind === 'off') return { backgroundColor: 'transparent' }
  const { veil } = treatmentOf(surface, metrics)
  const layers: string[] = []
  for (const [base, strength] of [[NEAR_WHITE, veil], [NEAR_BLACK, surface.dim ?? 0]] as const) {
    if (!strength) continue
    const color = alphaOf(base, Math.round(strength * 100))
    layers.push('linear-gradient(' + color + ', ' + color + ')')
  }
  layers.push('url(' + JSON.stringify(appearanceMediaUrl('asset', sessionId, surface.path, revision, surface.fileId)) + ')')
  return { backgroundImage: layers.join(', '), backgroundSize: 'cover', backgroundPosition: FOCUS_POS[surface.focus ?? 'center'] }
}

/** Apply only to the owner of this surface. Resetting a surface cannot recolour its neighbour. */
export function applyOwner(el: HTMLElement, sessionId: DocumentOwner, surface: SceneSurface, revision: number, metrics?: AssetMetrics) {
  clearOwner(el)
  if (surface.kind === 'builtin') return
  Object.assign(el.style, canvasBackgroundStyle(sessionId, surface, revision, metrics))
  if (surface.kind !== 'image') return
  const { ink } = treatmentOf(surface, metrics)
  el.dataset.novenInk = ink
  el.dataset.novenMaterial = appearanceMaterial(surface)
  if (surface.blur) el.style.setProperty('--nv-scene-blur', String(surface.blur) + 'px')
  const fg = ink === 'light' ? NEAR_WHITE : NEAR_BLACK
  const bg = ink === 'light' ? NEAR_BLACK : NEAR_WHITE
  const light = ink === 'light'
  const secondary = light ? alphaOf(fg, 78) : 'var(--dsw-static-neutral-bluish-700)'
  const values: Record<string, string> = {
    '--nv-primary-text': fg, '--dsw-alias-label-primary': fg, '--dsw-alias-menu-icon': fg,
    '--nv-secondary-text': secondary, '--dsw-alias-label-secondary': secondary,
    '--dsw-alias-label-caption': light ? alphaOf(fg, 60) : 'var(--dsw-static-neutral-bluish-600)',
    '--dsw-alias-label-tertiary': light ? alphaOf(fg, 70) : 'var(--dsw-static-neutral-bluish-700)',
    '--nv-surface': alphaOf(bg, light ? 62 : 72), '--nv-pane': alphaOf(bg, light ? 52 : 62),
    '--nv-canvas': alphaOf(bg, light ? 62 : 72), '--nv-divider': alphaOf(fg, light ? 18 : 14),
    '--nv-hover': alphaOf(fg, light ? 12 : 7), '--nv-select': `color-mix(in srgb, var(--nv-accent) ${light ? 70 : 72}%, ${fg})`,
    '--dsw-alias-bg-layer-1': alphaOf(bg, light ? 62 : 72), '--dsw-alias-bg-layer-2': alphaOf(bg, light ? 52 : 62),
    '--dsw-alias-interactive-bg-hover': alphaOf(fg, light ? 12 : 7), '--dsw-alias-border-l3': alphaOf(fg, light ? 18 : 14),
    '--dsw-specific-input-major': alphaOf(bg, light ? 88 : 92), '--dsw-alias-bg-base': alphaOf(bg, light ? 62 : 72),
    '--dsw-alias-bg-layer-3': alphaOf(bg, light ? 72 : 82),
    '--dsw-alias-markdown-code-block': alphaOf(fg, light ? 10 : 6), '--dsw-alias-markdown-code-block-banner': alphaOf(fg, light ? 14 : 10),
    '--dsw-alias-markdown-code-segment-selected': alphaOf(fg, light ? 16 : 12), '--dsw-alias-markdown-code-segment-unselected': alphaOf(fg, light ? 8 : 5),
    '--dsw-alias-settings-card-fill': alphaOf(bg, light ? 52 : 62), '--dsw-alias-bg-document-preview': alphaOf(bg, light ? 62 : 72),
  }
  for (const [k, v] of Object.entries(values)) el.style.setProperty(k, v)
}

/**
 * @returns Cleanup for a mounted scene owner. A slow image measurement cannot repaint
 * a room that replaced it or a surface that has since been cleared.
 */
export function paintScene(el: HTMLElement, session: DocumentOwner, surface: SceneSurface, view: SceneView, onPaint?: () => void) {
  let active = true
  const paint = (metrics?: AssetMetrics) => {
    if (!active) return
    applyOwner(el, session, surface, view.revision, metrics)
    onPaint?.()
  }
  const metrics = surface.kind === 'image' ? view.metrics[surface.path] : undefined
  paint(metrics)
  if (surface.kind === 'image' && !metrics) void ensureMetrics(session, surface.path, view.revision, surface.fileId).then(paint)
  return () => { active = false; clearOwner(el) }
}

async function upload(sessionId: DocumentOwner, file: File, route: 'asset' | 'audio-asset' | 'video-asset'): Promise<string> {
  const res = await fetch(`api/noven-appearance/${route}?${documentQuery(sessionId)}`, {
    method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: await file.arrayBuffer(),
  })
  if (!res.ok) throw new Error(`upload ${String(res.status)}`)
  return (await res.json() as { path: string }).path
}

export const uploadAppearanceImage = (sessionId: DocumentOwner, file: File): Promise<string> => upload(sessionId, file, 'asset')
export const uploadAppearanceAudio = (sessionId: DocumentOwner, file: File): Promise<string> => upload(sessionId, file, 'audio-asset')
export const uploadAppearanceVideo = (sessionId: DocumentOwner, file: File): Promise<string> => upload(sessionId, file, 'video-asset')

export interface AppearanceEffectsInjected {
  readonly current: ObservableSnapshot<DocumentOwner | undefined>
  readonly scheme: ObservableSnapshot<'light' | 'dark'>
  readonly theme: { getTheme(): { active: { colorScheme: 'light' | 'dark' } }; setTheme(mode: 'light' | 'dark'): void }
  readonly hostManagedTheme?: boolean
}

export function AppearanceEffects({ current, scheme, theme, hostManagedTheme = false }: AppearanceEffectsInjected): ReactNode {
  const sessionId = useSyncExternalStore(current.subscribe, current.getSnapshot, current.getSnapshot)
  const view = useAppearance(sessionId)

  useEffect(() => {
    const doc = document.documentElement
    if (sessionId === undefined || view === undefined) {
      for (const sel of ['[data-product-frame]', '[data-conversation-root]']) {
        const el = document.querySelector<HTMLElement>(sel)
        if (el !== null) clearOwner(el)
      }
      for (const attr of ['data-noven-shell-appearance', 'data-noven-conversation-appearance', 'data-noven-conversation-image', 'data-noven-assistant-avatar']) {
        doc.removeAttribute(attr)
      }
      return
    }
    if (!hostManagedTheme && theme.getTheme().active.colorScheme !== view.visual.view) theme.setTheme(view.visual.view)
    const frame = view.layers.frame.surface
    const conv = view.layers.conversation.surface
    const mounts = new Map<string, { el: HTMLElement; dispose: () => void }>()
    const paint = () => {
      for (const [selector, surface] of [['[data-product-frame]', frame], ['[data-conversation-root]', conv]] as const) {
        const el = document.querySelector<HTMLElement>(selector)
        const current = mounts.get(selector)
        if (el === current?.el) continue
        current?.dispose()
        if (el) mounts.set(selector, { el, dispose: paintScene(el, sessionId, surface, view) })
        else mounts.delete(selector)
      }
    }
    paint()
    doc.toggleAttribute('data-noven-shell-appearance', frame.kind === 'image')
    doc.toggleAttribute('data-noven-conversation-appearance', conv.kind !== 'builtin')
    doc.toggleAttribute('data-noven-conversation-image', conv.kind === 'image')
    doc.toggleAttribute('data-noven-assistant-avatar', view.avatar !== null)
    let raf = 0
    const schedulePaint = (): void => {
      if (raf === 0) raf = requestAnimationFrame(() => { raf = 0; paint() })
    }
    const observer = new MutationObserver(() => {
      if (!mounts.get('[data-conversation-root]')?.el.isConnected || !mounts.get('[data-product-frame]')?.el.isConnected) schedulePaint()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', schedulePaint)
    document.addEventListener('visibilitychange', schedulePaint)
    return () => {
      window.removeEventListener('resize', schedulePaint)
      document.removeEventListener('visibilitychange', schedulePaint)
      observer.disconnect()
      for (const owner of mounts.values()) owner.dispose()
      if (raf !== 0) cancelAnimationFrame(raf)
    }
  }, [sessionId, theme, view, hostManagedTheme])

  useEffect(() => {
    if (sessionId === undefined || hostManagedTheme) return
    return scheme.subscribe(() => {
      const cur = currentAppearance(sessionId)
      if (cur !== undefined && scheme.getSnapshot() !== cur.visual.view) theme.setTheme(cur.visual.view)
    })
  }, [sessionId, scheme, theme, hostManagedTheme])

  return null
}
