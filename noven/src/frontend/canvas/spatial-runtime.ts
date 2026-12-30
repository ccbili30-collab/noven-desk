/**
 * Central Spatial Attention & Live-Sticker Runtime (`spatial-runtime.ts`).
 *
 * Separates two orthogonal concepts:
 * 1. **Attention (Exclusive = 1)**: Only one interactive target holds active
 *    keyboard/pointer hijack at a time — either one live sticker (`sticker:<id>`)
 *    or the chat composer (`chat`), or `none`.
 *    - Composer green outline ONLY lights up when there is attention contention
 *      (at least one live sticker is running AND focus returns to chat).
 * 2. **Running State (Concurrent = N)**: Multiple HTML/video/3D stickers can run
 *    concurrently across the canvas (and across sessions).
 *    - Tracks per-sticker load (`normal` | `warn` | `high`) and global load
 *      (`normal` | `warn` | `high`) via zero-idle rAF frame-time sampling
 *      (sampler automatically stops when 0 stickers are running).
 *
 * @module noven-shell/client/canvas/spatial-runtime
 */

import { bindStickerPull } from './desk-morph.ts'
import { physicalDesk } from './physical-desk.ts'
import { motionPreference } from '../../controls/motion/timing.ts'
import { nativeButton, nativeItem,setNativeAction } from '../ui/native-action.ts'
import {trashHit} from './trash-hit.ts'
import { computeNearestMorphPairs, syncSlidingPill } from '../motion/spatial-motion.ts'
import { paintDeskTheme } from '../styles/desk-theme.ts'
import { scrollGrip } from './desk-scroll.ts'
import { folderTarget } from './folder-target.ts'
import { hand } from '../motion/hand.ts'
import { observeComposition } from '../../controls/keyboard-composition.ts'
import { scaledImage } from '../read-file.ts'
import { resolveHeroMoment,skyArt } from '../art.ts'
import { starterImage } from './starter-image.ts'
import { fileIconName, splitFileTitle } from '../ui/fileGlyph.tsx'
import { iconMarkup } from '../../controls/icons/markup.ts'
import { projectArt } from './spatial-media.ts'
import { deskSelection } from './desk-selection.ts'
import { workspaceSearch } from './workspace-search.ts'
import { layoutStorageKey } from 'noven-ledger/workspace-model'
import { isAutomaticDesk, spatialGrid } from 'noven-ledger/workspace-board'

export type LoadLevel = 'normal' | 'warn' | 'high'
export type LiveStickerKind = 'html' | '3d' | 'video' | 'media'

export interface LiveStickerEntry {
  readonly id: string
  readonly scopeId: string
  readonly title: string
  readonly kind: LiveStickerKind
  readonly startedAt: number
  readonly baseWeight: number
  readonly loadLevel: LoadLevel
}

export type AttentionTarget =
  | { readonly kind: 'none' }
  | { readonly kind: 'chat' }
  | { readonly kind: 'sticker'; readonly id: string }

export interface SpatialRuntimeSnapshot {
  readonly running: readonly LiveStickerEntry[]
  readonly attention: AttentionTarget
  readonly globalLoad: LoadLevel
  readonly composerCompeting: boolean
  readonly avgFrameMs: number
}

type Listener = () => void
type StopHandler = (id: string) => void

function weightOf(kind: LiveStickerKind): number {
  if (kind === '3d') return 2.5
  if (kind === 'video') return 1.5
  return 1
}

function classifyStickerLoad(entry: { baseWeight: number }, avgFrameMs: number, totalWeight: number): LoadLevel {
  if (avgFrameMs > 42 && entry.baseWeight >= 1.5) return 'high'
  if (avgFrameMs > 55) return 'high'
  if (entry.baseWeight >= 2.5 && (avgFrameMs > 26 || totalWeight >= 4)) return 'high'
  if (entry.baseWeight >= 2.2 || avgFrameMs > 24 || (totalWeight >= 4.5 && entry.baseWeight >= 1.5)) return 'warn'
  return 'normal'
}

function classifyGlobalLoad(count: number, totalWeight: number, avgFrameMs: number): LoadLevel {
  if (count === 0) return 'normal'
  if (count >= 5 || totalWeight >= 7 || avgFrameMs > 42) return 'high'
  if (count >= 3 || totalWeight >= 4 || avgFrameMs > 24) return 'warn'
  return 'normal'
}

class SpatialRuntimeEngine {
  readonly motionPreference = motionPreference
  readonly item = nativeItem
  readonly composition = observeComposition
  readonly scaledImage = scaledImage
  readonly sky = ()=>skyArt(resolveHeroMoment(new Date().getHours()))
  readonly starterImage = starterImage
  readonly fileIconName = fileIconName
  readonly splitFileTitle = splitFileTitle
  readonly icon = iconMarkup
  readonly button = nativeButton
  readonly setAction = setNativeAction
  readonly trashHit = trashHit
  readonly scrollGrip = scrollGrip
  readonly folderTarget = folderTarget
  readonly hand = hand
  readonly physicalDesk = physicalDesk
  readonly isAutomaticDesk = isAutomaticDesk
  readonly bindStickerPull = bindStickerPull
  readonly paintTheme = paintDeskTheme
  readonly pairTiles = computeNearestMorphPairs
  readonly slide = syncSlidingPill
  readonly grid: typeof spatialGrid = spatialGrid
  readonly projectArt: typeof projectArt = projectArt
  readonly storageKey: typeof layoutStorageKey = layoutStorageKey
  readonly selection: typeof deskSelection = deskSelection
  readonly search: typeof workspaceSearch = workspaceSearch
  private readonly entries = new Map<string, LiveStickerEntry>()
  private readonly stopHandlers = new Map<string, StopHandler>()
  private readonly listeners = new Set<Listener>()
  private attention: AttentionTarget = { kind: 'none' }
  private avgFrameMs = 16.6
  private rafId = 0
  private lastTick = 0
  private sampleAccum = 0
  private sampleCount = 0
  private snapshot: SpatialRuntimeSnapshot = {
    running: [],
    attention: { kind: 'none' },
    globalLoad: 'normal',
    composerCompeting: false,
    avgFrameMs: 16.6,
  }

  private emit(): void {
    const raw = [...this.entries.values()]
    const totalWeight = raw.reduce((sum, e) => sum + e.baseWeight, 0)
    const updated: LiveStickerEntry[] = raw.map(e => {
      const loadLevel = classifyStickerLoad(e, this.avgFrameMs, totalWeight)
      return loadLevel === e.loadLevel ? e : { ...e, loadLevel }
    })
    for (const u of updated) this.entries.set(u.id, u)
    const globalLoad = classifyGlobalLoad(updated.length, totalWeight, this.avgFrameMs)
    const composerCompeting = updated.length > 0 && this.attention.kind === 'chat'
    this.snapshot = {
      running: updated,
      attention: this.attention,
      globalLoad,
      composerCompeting,
      avgFrameMs: Math.round(this.avgFrameMs * 10) / 10,
    }
    for (const fn of this.listeners) fn()
  }

  private ensureSampler(): void {
    if (this.entries.size === 0) {
      if (this.rafId !== 0) {
        cancelAnimationFrame(this.rafId)
        this.rafId = 0
      }
      this.avgFrameMs = 16.6
      return
    }
    if (this.rafId !== 0 || typeof requestAnimationFrame === 'undefined') return
    this.lastTick = performance.now()
    this.sampleAccum = 0
    this.sampleCount = 0
    const tick = (now: number): void => {
      const dt = now - this.lastTick
      this.lastTick = now
      // Ignore tab-switch spikes (> 250ms) so backgrounding doesn't false-alarm red.
      if (dt > 0 && dt < 250) {
        this.sampleAccum += dt
        this.sampleCount += 1
      }
      if (this.sampleCount >= 45) {
        this.avgFrameMs = this.sampleAccum / this.sampleCount
        this.sampleAccum = 0
        this.sampleCount = 0
        this.emit()
      }
      if (this.entries.size > 0) this.rafId = requestAnimationFrame(tick)
      else this.rafId = 0
    }
    this.rafId = requestAnimationFrame(tick)
  }

  getSnapshot(): SpatialRuntimeSnapshot {
    return this.snapshot
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  startSticker(
    opts: { readonly id: string; readonly scopeId: string; readonly title: string; readonly kind: LiveStickerKind },
    onStop?: StopHandler,
  ): void {
    const baseWeight = weightOf(opts.kind)
    const existing = this.entries.get(opts.id)
    if (!existing) {
      this.entries.set(opts.id, {
        id: opts.id,
        scopeId: opts.scopeId,
        title: opts.title,
        kind: opts.kind,
        startedAt: Date.now(),
        baseWeight,
        loadLevel: baseWeight >= 2.2 ? 'warn' : 'normal',
      })
    }
    if (onStop) this.stopHandlers.set(opts.id, onStop)
    this.attention = { kind: 'sticker', id: opts.id }
    this.ensureSampler()
    this.emit()
  }

  stopSticker(id: string): void {
    const handler = this.stopHandlers.get(id)
    this.stopHandlers.delete(id)
    const existed = this.entries.delete(id)
    if (this.attention.kind === 'sticker' && this.attention.id === id) {
      this.attention = { kind: 'none' }
    }
    if (existed) {
      handler?.(id)
      this.ensureSampler()
      this.emit()
    }
  }

  stopAll(): void {
    const ids = [...this.entries.keys()]
    for (const id of ids) {
      const handler = this.stopHandlers.get(id)
      this.stopHandlers.delete(id)
      this.entries.delete(id)
      handler?.(id)
    }
    this.attention = { kind: 'none' }
    this.ensureSampler()
    this.emit()
  }

  focusSticker(id: string): void {
    if (!this.entries.has(id)) return
    if (this.attention.kind === 'sticker' && this.attention.id === id) return
    this.attention = { kind: 'sticker', id }
    this.emit()
  }

  focusChat(): void {
    if (this.attention.kind === 'chat') return
    this.attention = { kind: 'chat' }
    this.emit()
  }

  blurAttention(): void {
    if (this.attention.kind === 'none') return
    this.attention = { kind: 'none' }
    this.emit()
  }
}

export const spatialRuntime = new SpatialRuntimeEngine()

declare global {
  interface Window {
    __NOVEN_SPATIAL_RUNTIME__?: SpatialRuntimeEngine
  }
}

if (typeof window !== 'undefined') {
  window.__NOVEN_SPATIAL_RUNTIME__ = spatialRuntime
}
