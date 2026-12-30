/**
 * One application-wide audio owner + root reconciliation effect.
 * @module noven-shell/client/soundtrack
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import type { ObservableSnapshot } from 'noven-store'
import { appearanceMediaUrl } from './appearance-media.ts'
import type { SceneTrack } from '../appearance/model.ts'
import type { NovenSubject } from './arrangement.ts'
import { useCanvasScene } from './canvas/useCanvasScene.ts'

export type ResolvedSoundtrack = SceneTrack

export interface SoundtrackOwner {
  readonly sessionId: DocumentOwner
  readonly workspaceRoot?: string
  readonly filePath?: string
}

export interface SoundtrackPlayback {
  readonly status: 'idle' | 'loading' | 'playing' | 'paused' | 'error'
  readonly owner?: SoundtrackOwner
  readonly track?: ResolvedSoundtrack
  readonly revision: number
  readonly error?: string
}

interface ActiveAudio { readonly element: HTMLAudioElement; timer?: number | undefined }

const sameTrack = (lo: SoundtrackOwner | undefined, l: ResolvedSoundtrack | undefined, ro: SoundtrackOwner, r: ResolvedSoundtrack): boolean =>
  l?.path === r.path && l.fileId === r.fileId && (lo?.workspaceRoot !== undefined && ro.workspaceRoot !== undefined
    ? lo.workspaceRoot === ro.workspaceRoot
    : lo?.sessionId === ro.sessionId)

export const soundtrackAssetUrl = (sessionId: DocumentOwner, track: ResolvedSoundtrack, revision: number): string =>
  appearanceMediaUrl('audio-asset', sessionId, track.path, revision, track.fileId)

/**
 * [设计意图] 页面切换更新一个播放设备。用户暂停优先于一切自动切歌，入场短片
 * 临时让音乐让位。换曲时允许旧曲淡出，迟到的播放回执不能改动按钮或重新出声。
 */
export class SoundtrackController {
  private snapshot: SoundtrackPlayback = { status: 'idle', revision: 0 }
  private readonly listeners = new Set<() => void>()
  private active: ActiveAudio | undefined
  private readonly retiring = new Set<ActiveAudio>()
  private generation = 0
  private userPaused = false
  private held = 0

  readonly getSnapshot = (): SoundtrackPlayback => this.snapshot
  readonly subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private publish(s: SoundtrackPlayback): void { this.snapshot = s; for (const fn of [...this.listeners]) fn() }

  private fade(active: ActiveAudio, finish: () => void): void {
    if (active.timer !== undefined) window.clearTimeout(active.timer)
    const { element } = active
    const init = element.volume
    let step = 0
    const tick = (): void => {
      step += 1
      element.volume = init * Math.max(0, 1 - step / 4)
      if (step < 4) { active.timer = window.setTimeout(tick, 25); return }
      active.timer = undefined; finish()
    }
    tick()
  }

  private discard(active: ActiveAudio): void {
    if (active.timer !== undefined) window.clearTimeout(active.timer)
    active.element.onended = null; active.element.pause(); active.element.removeAttribute('src'); active.element.load()
    this.retiring.delete(active)
  }

  private stopAudio(): void {
    const a = this.active; this.active = undefined
    if (a === undefined) return
    if (a.element.paused) { this.discard(a); return }
    this.retiring.add(a)
    this.fade(a, () => { this.discard(a) })
  }

  private rampTo(active: ActiveAudio, target: number, ms: number): void {
    if (active.timer !== undefined) { window.clearTimeout(active.timer); active.timer = undefined }
    if (ms <= 0) { active.element.volume = target; return }
    const t0 = performance.now()
    const step = (): void => {
      const p = Math.min(1, (performance.now() - t0) / ms)
      active.element.volume = target * p
      active.timer = p < 1 ? window.setTimeout(step, 30) : undefined
    }
    step()
  }

  hold(): void {
    this.held += 1; this.generation += 1
    if (this.active !== undefined) {
      const a = this.active
      this.fade(a, () => { a.element.pause() })
      this.publish({ ...this.snapshot, status: 'paused' })
      return
    }
    this.publish(this.snapshot.status === 'idle' ? { ...this.snapshot } : { ...this.snapshot, status: 'paused' })
  }

  release(fadeInMs = 0): void {
    if (this.held === 0 || --this.held > 0) return
    const { owner, track, revision } = this.snapshot
    if (owner !== undefined && track !== undefined && !this.userPaused) void this.play(owner, track, revision, fadeInMs)
  }

  private stop(status: 'idle' | 'paused', owner?: SoundtrackOwner, track?: ResolvedSoundtrack, revision = 0): void {
    this.generation += 1
    if (status === 'paused') {
      // 用户看到“暂停”时，正在淡出的上一首也必须静音。保留当前曲目的播放位置。
      for (const old of this.retiring) this.discard(old)
      const active = this.active
      if (active) {
        if (active.timer !== undefined) window.clearTimeout(active.timer)
        active.timer = undefined
        active.element.pause()
      }
    } else this.stopAudio()
    this.publish(status === 'paused' && owner && track ? { status, owner, track, revision } : { status, revision })
  }

  private async play(owner: SoundtrackOwner, track: ResolvedSoundtrack, revision: number, fadeInMs = 0): Promise<void> {
    const gen = ++this.generation
    if (!sameTrack(this.snapshot.owner, this.snapshot.track, owner, track)) this.stopAudio()
    const active = this.active ?? { element: new Audio(soundtrackAssetUrl(owner.sessionId, track, revision)) }
    if (active.timer !== undefined) { window.clearTimeout(active.timer); active.timer = undefined }
    active.element.loop = track.loop ?? true
    const target = track.volume ?? 0.4
    active.element.volume = fadeInMs > 0 ? 0 : target
    active.element.preload = 'auto'
    this.active = active
    this.publish({ status: 'loading', owner, track, revision })
    active.element.onended = () => {
      if (this.active === active && !active.element.loop) {
        this.stop('paused', this.snapshot.owner, this.snapshot.track, this.snapshot.revision)
      }
    }
    try {
      await active.element.play()
      if (this.generation !== gen) { if (this.active !== active || this.snapshot.status === 'paused') active.element.pause(); return }
      this.publish({ ...this.snapshot, status: 'playing' })
      if (fadeInMs > 0) this.rampTo(active, target, fadeInMs)
    } catch (err: unknown) {
      if (this.generation !== gen) return
      this.publish({ ...this.snapshot, status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  }

  toggle(): void {
    const { owner, track, revision } = this.snapshot
    if (owner === undefined || track === undefined) return
    if (this.held > 0) return
    if (this.snapshot.status === 'playing' || this.snapshot.status === 'loading') { this.userPaused = true; this.stop('paused', owner, track, revision); return }
    this.userPaused = false
    void this.play(owner, track, revision)
  }

  reconcile(owner: SoundtrackOwner, track: ResolvedSoundtrack | null, revision: number): void {
    if (track !== null && this.snapshot.status !== 'idle' && sameTrack(this.snapshot.owner, this.snapshot.track, owner, track)) {
      if (this.active !== undefined && this.active.timer === undefined) {
        this.active.element.loop = track.loop ?? true
        this.active.element.volume = track.volume ?? 0.4
      }
      this.publish({ ...this.snapshot, owner, track, revision })
      return
    }
    this.generation += 1
    this.stopAudio()
    if (track === null) this.publish({ status: 'idle', revision })
    else if (this.held || this.userPaused) this.publish({ status: 'paused', owner, track, revision })
    else void this.play(owner, track, revision)
  }

  /** Stop without an outgoing fade when the application releases the effect. */
  dispose(): void {
    this.generation += 1
    if (this.active) this.discard(this.active)
    for (const old of this.retiring) this.discard(old)
    this.active = undefined
    this.held = 0
    this.userPaused = false
    this.publish({ status: 'idle', revision: 0 })
  }

  /** Prevent a previous project from remaining audible while the new one loads. */
  clear(): void {
    if (this.snapshot.status !== 'idle') this.stop('idle')
  }
}

const controller = new SoundtrackController()
export const useSoundtrackPlayback = (): SoundtrackPlayback =>
  useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
export const toggleSoundtrack = (): void => { controller.toggle() }
export const holdSoundtrack = (): void => { controller.hold() }
export const releaseSoundtrack = (fadeInMs = 0): void => { controller.release(fadeInMs) }

export interface SoundtrackEffectsInjected {
  readonly current: ObservableSnapshot<DocumentOwner | undefined>
  readonly subject: ObservableSnapshot<NovenSubject>
}

export function SoundtrackEffects({ current, subject }: SoundtrackEffectsInjected): null {
  const sessionId = useSyncExternalStore(current.subscribe, current.getSnapshot)
  const canvas = useSyncExternalStore(subject.subscribe, subject.getSnapshot) === 'canvas'
  const { base, room, file, where } = useCanvasScene(sessionId)
  const playback = useSoundtrackPlayback()
  useEffect(() => () => controller.dispose(), [])
  useEffect(() => {
    if (!sessionId || !base) { controller.clear(); return }
    if (canvas && ((where?.roomId && !room) || (where?.fileId && !file))) return
    const selected = canvas && file?.overrides.tab?.audio ? file
      : canvas && room?.overrides.tab?.audio ? room : base
    const filePath = selected === file ? where?.file : selected === room ? where?.room : undefined
    const track = canvas ? selected.overrides.tab?.audio ?? base.defaults.audio ?? null : base.audio.track
    controller.reconcile({ sessionId, ...(base.workspaceRoot && { workspaceRoot: base.workspaceRoot }), ...(filePath && { filePath }) }, track, selected.revision)
  }, [sessionId, canvas, base, room, file, where])
  useEffect(() => {
    if (playback.status !== 'error') return
    const retry = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('.nv-sound-key')) return
      if (controller.getSnapshot().status === 'error') controller.toggle()
    }
    window.addEventListener('pointerdown', retry, { once: true })
    return () => { window.removeEventListener('pointerdown', retry) }
  }, [playback.status])
  return null
}
