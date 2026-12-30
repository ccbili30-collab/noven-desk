/**
 * The creation hero: an unclipped time-linked mountain-sea engraving paired
 * with an anthropomorphic AI presence that either naps (sleepy hours) or slacks
 * off (awake hours: idling, humming Big Fat Fish song in pure text, or playing
 * a 1-line text Chrome Dino game with its own kaomoji reactions), then snaps
 * straight into a friendly proper greeting with retro emoticons/emojis when
 * clicked ("caught slacking")—and attaches that opening moment to the Session's
 * lower-layer runtime context.
 *
 * One component serves both homes — the 创作 page and an empty conversation's
 * hero brand slot — so the front door never forks into two visual languages.
 * @module noven-shell/client/create-hero
 */
import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { resolveHeroMoment, skyArt } from './art.ts'
import type { NovenShellLocaleKey, ShellT } from './locales.ts'

type SlackMode = 'idle' | 'sing' | 'dino'

const SONG_KEYS: readonly [NovenShellLocaleKey, ...NovenShellLocaleKey[]] = [
  'create.greet.song.0',
  'create.greet.song.1',
  'create.greet.song.2',
  'create.greet.song.3',
  'create.greet.song.4',
  'create.greet.song.5',
]

/** Retro ASCII emoticons (all with mouths — no mouthless `^ ^`) + playful/absurd emojis for caught proper greetings. */
const PROPER_SUFFIXES: readonly string[] = [
  ':P', ':D', ':)', ';)', ':3', 'XD', '=w=', '>:)', ':v', ':-)',
  '👋', '👍', '🫡', '✨', '☕', '🐟', '🦆', '🫠', '👀', '✌️', '🦖', '🎉', '👌', '🤸',
]

/** Rounded Japanese kaomoji series reserved exclusively for mini-game win/lose reactions (distinct from retro ASCII). */
const GAME_HAPPY_KAOMOJI: readonly string[] = ['(ﾉ>ω<)ﾉ', '(๑•̀ㅂ•́)و✧', '(≧▽≦)']
const GAME_SAD_KAOMOJI: readonly string[] = ['(；´Д｀)', '(´；ω；`)', '(╥﹏╥)']

function readCurrentHour(): number {
  return new Date().getHours()
}

interface DinoState {
  cactus: number
  score: number
  jumping: boolean
  outcome: 'run' | 'win' | 'lose'
  hold: number
  moodIdx: number
}

const TRACK_LEN = 9

function stepDino(prev: DinoState): DinoState {
  if (prev.outcome !== 'run') {
    if (prev.hold > 0) return { ...prev, hold: prev.hold - 1 }
    return { cactus: TRACK_LEN - 1, score: prev.outcome === 'win' ? prev.score : 0, jumping: false, outcome: 'run', hold: 0, moodIdx: (prev.moodIdx + 1) % 3 }
  }
  const nextCactus = prev.cactus - 1
  if (nextCactus === 1) {
    // Usually jumps cleanly; occasionally gets distracted and bonks the cactus!
    const bonk = Math.random() < 0.24
    if (bonk) return { ...prev, cactus: 1, jumping: false, outcome: 'lose', hold: 6, moodIdx: (prev.moodIdx + 1) % 3 }
    return { ...prev, cactus: 1, jumping: true, score: prev.score + 10 }
  }
  if (nextCactus <= 0) {
    const nextScore = prev.score + 10
    if (nextScore >= 50 && nextScore % 50 === 0) {
      return { cactus: TRACK_LEN - 1, score: nextScore, jumping: false, outcome: 'win', hold: 5, moodIdx: (prev.moodIdx + 1) % 3 }
    }
    return { ...prev, cactus: TRACK_LEN - 1, jumping: false, score: nextScore }
  }
  return { ...prev, cactus: nextCactus, jumping: false, score: prev.score + 2 }
}

function renderDinoLine(st: DinoState, retryLabel: string): string {
  if (st.outcome === 'lose') {
    const sad = GAME_SAD_KAOMOJI[st.moodIdx % GAME_SAD_KAOMOJI.length]
    return st.hold > 3 ? `💥🦖🌵 ${st.score} ${sad}` : `${retryLabel} ${sad}`
  }
  if (st.outcome === 'win') {
    const happy = GAME_HAPPY_KAOMOJI[st.moodIdx % GAME_HAPPY_KAOMOJI.length]
    return `🦖✨ ${st.score} ${happy}`
  }
  const cells = Array.from({ length: TRACK_LEN }, () => '_')
  if (st.cactus >= 0 && st.cactus < TRACK_LEN) cells[st.cactus] = '🌵'
  const dino = st.jumping ? '🦖^' : '🦖'
  cells[0] = dino
  return `${cells.join('')} ${st.score}`
}

interface CharPhysics {
  x: number
  y: number
  rot: number
}

/**
 * The hero itself: tight-cropped seamless mountain-sea engraving paired with
 * a sleepy/awake slacking AI presence that snaps into proper greeting on click.
 */
export function CreateHero({ t, onGreeting }: {
  readonly t: ShellT
  readonly onGreeting?: (slacking: string, proper: string, caught: boolean) => void
}) {
  const [hour, setHour] = useState<number>(readCurrentHour)
  const moment = resolveHeroMoment(hour)
  const [seed] = useState<number>(() => Math.floor(Math.random() * 1000))
  const [caught, setCaught] = useState<boolean>(false)

  // Awake hours pick randomly among: idle daydream, singing Big Fat Fish song, or playing text Chrome Dino!
  const slackMode: SlackMode = useMemo(() => {
    if (moment.energy === 'sleepy') return 'idle'
    const roll = seed % 3
    return roll === 0 ? 'idle' : roll === 1 ? 'sing' : 'dino'
  }, [moment.energy, seed])

  const [songIdx, setSongIdx] = useState<number>(() => seed % SONG_KEYS.length)
  const [dino, setDino] = useState<DinoState>(() => ({
    cactus: TRACK_LEN - 2,
    score: 0,
    jumping: false,
    outcome: 'run',
    hold: 0,
    moodIdx: seed % 3,
  }))

  useEffect(() => {
    const syncHour = (): void => {
      if (document.visibilityState !== 'visible') return
      const next = readCurrentHour()
      setHour(prev => (prev === next ? prev : next))
    }
    let timer = 0
    const arm = (): void => {
      const now = new Date()
      const msToNextHour = (60 - now.getMinutes()) * 60_000 - now.getSeconds() * 1000 + 200
      timer = window.setTimeout(() => { syncHour(); arm() }, Math.max(5_000, msToNextHour))
    }
    arm()
    document.addEventListener('visibilitychange', syncHour)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', syncHour) }
  }, [])

  // Advance Big Fat Fish lyric ticker while singing (stops once caught; pauses when hidden).
  useEffect(() => {
    if (caught || slackMode !== 'sing') return
    let alive = true
    let timer = 0
    const tick = (): void => {
      timer = window.setTimeout(() => {
        if (!alive) return
        if (document.visibilityState === 'visible') setSongIdx(i => (i + 1) % SONG_KEYS.length)
        tick()
      }, 3200)
    }
    tick()
    return () => { alive = false; window.clearTimeout(timer) }
  }, [caught, slackMode])

  // Advance pure-text Chrome Dino runner while playing (stops once caught; pauses when hidden).
  useEffect(() => {
    if (caught || slackMode !== 'dino') return
    let alive = true
    let timer = 0
    const tick = (): void => {
      timer = window.setTimeout(() => {
        if (!alive) return
        if (document.visibilityState === 'visible') setDino(stepDino)
        tick()
      }, 340)
    }
    tick()
    return () => { alive = false; window.clearTimeout(timer) }
  }, [caught, slackMode])

  const idleKey = moment.slacking[seed % moment.slacking.length] ?? moment.slacking[0]
  const properKey = moment.proper[seed % moment.proper.length] ?? moment.proper[0]
  const suffix = PROPER_SUFFIXES[seed % PROPER_SUFFIXES.length] ?? ':P'

  const properText = `${t(properKey)} ${suffix}`
  const slackingDisplay = slackMode === 'sing'
    ? t(SONG_KEYS[songIdx % SONG_KEYS.length] ?? SONG_KEYS[0])
    : slackMode === 'dino'
      ? renderDinoLine(dino, t('create.greet.dino.retry'))
      : t(idleKey)

  // Stable description for runtime-context injection (so ticking dino/song frames never spam the API).
  const slackingSummary = useMemo(() => {
    if (slackMode === 'sing') return `${t(SONG_KEYS[0])} (singing the Big Fat Fish song)`
    if (slackMode === 'dino') return '🦖___🌵___ (playing a text Chrome Dino mini-game)'
    return t(idleKey)
  }, [slackMode, idleKey, t])

  useEffect(() => {
    onGreeting?.(slackingSummary, properText, caught)
  }, [onGreeting, slackingSummary, properText, caught])

  const displayText = caught ? properText : slackingDisplay
  const chars = useMemo(() => Array.from(displayText), [displayText])

  const stageRef = useRef<HTMLDivElement | null>(null)
  const charRefs = useRef<(HTMLSpanElement | null)[]>([])
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false })
  const physicsRef = useRef<CharPhysics[]>([])
  const ribbonPosRef = useRef<{ x: number; y: number }>({ x: 0, y: -22 })
  const caughtRef = useRef<boolean>(caught)
  caughtRef.current = caught

  // Sync per-character slots without resetting ribbon drift when song/dino ticks.
  useEffect(() => {
    const prev = physicsRef.current
    const n = chars.length
    const base = ribbonPosRef.current
    const next: CharPhysics[] = []
    for (let i = 0; i < n; i++) {
      const sample = prev[Math.min(i, Math.max(0, prev.length - 1))]
      next.push({
        x: sample?.x ?? base.x,
        y: sample?.y ?? base.y,
        rot: sample?.rot ?? 0,
      })
    }
    physicsRef.current = next
  }, [chars, caught])

  useEffect(() => {
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) return

    let raf = 0
    const start = performance.now()
    const WIND_RADIUS = 190
    const SKY_ALTITUDE = -22

    const tick = (now: number): void => {
      const tSec = (now - start) / 1000
      const states = physicsRef.current
      const spans = charRefs.current
      const stage = stageRef.current
      const isCaught = caughtRef.current

      if (stage !== null && states.length === chars.length) {
        const stageRect = stage.getBoundingClientRect()
        const ptr = pointerRef.current

        let targetRibbonX = isCaught ? 0 : Math.sin(tSec * 0.34) * 18
        let targetRibbonY = isCaught ? 0 : SKY_ALTITUDE + Math.sin(tSec * 0.52) * 5.5

        if (!isCaught && ptr.active) {
          const midX = stageRect.width * 0.5 + ribbonPosRef.current.x
          const midY = stageRect.height + ribbonPosRef.current.y - 22
          const rdx = midX - ptr.x
          const rdy = midY - ptr.y
          const rdist = Math.hypot(rdx, rdy)
          if (rdist < 240 && rdist > 1) {
            const p = (1 - rdist / 240) ** 2
            targetRibbonX += (rdx / rdist) * p * 26
            targetRibbonY += (rdy / rdist) * p * 8 - p * 4
          }
        }

        const ribbonEase = isCaught ? 0.2 : 0.055
        ribbonPosRef.current.x += (targetRibbonX - ribbonPosRef.current.x) * ribbonEase
        ribbonPosRef.current.y += (targetRibbonY - ribbonPosRef.current.y) * ribbonEase
        const rx = ribbonPosRef.current.x
        const ry = ribbonPosRef.current.y

        let maxResidual = Math.abs(rx) + Math.abs(ry)
        for (const [i, st] of states.entries()) {
          const el = spans[i]
          if (el === null || el === undefined) continue

          const phase = tSec * 1.05 - i * 0.32
          let targetY = isCaught ? 0 : ry + Math.sin(phase) * 2.2

          if (!isCaught && ptr.active) {
            const rect = el.getBoundingClientRect()
            const cx = rect.left + rect.width * 0.5 - stageRect.left
            const cy = rect.top + rect.height * 0.5 - stageRect.top
            const dist = Math.hypot(cx - ptr.x, cy - ptr.y)
            if (dist < WIND_RADIUS && dist > 0.5) {
              const power = (1 - dist / WIND_RADIUS) ** 2
              const pushDir = cy >= ptr.y ? 1 : -1
              targetY += pushDir * power * 7
            }
          }

          const charEase = isCaught ? 0.22 : 0.09
          st.x += ((isCaught ? 0 : rx) - st.x) * charEase
          st.y += (targetY - st.y) * charEase
        }

        for (const [i, st] of states.entries()) {
          const el = spans[i]
          if (el === null || el === undefined) continue

          let targetRot = 0
          if (!isCaught) {
            const prevY = states[i - 1]?.y ?? st.y
            const nextY = states[i + 1]?.y ?? st.y
            targetRot = Math.atan2(nextY - prevY, 96) * (180 / Math.PI)
            targetRot = Math.max(-4, Math.min(4, targetRot))
          }
          st.rot += (targetRot - st.rot) * (isCaught ? 0.24 : 0.12)

          maxResidual = Math.max(maxResidual, Math.abs(st.x), Math.abs(st.y), Math.abs(st.rot))
          el.style.transform = `translate3d(${st.x.toFixed(2)}px, ${st.y.toFixed(2)}px, 0) rotate(${st.rot.toFixed(2)}deg)`
        }

        if (isCaught && maxResidual < 0.06) {
          for (let i = 0; i < spans.length; i++) {
            const el = spans[i]
            if (el !== null && el !== undefined) el.style.transform = ''
          }
          return
        }
      }
      raf = window.requestAnimationFrame(tick)
    }

    raf = window.requestAnimationFrame(tick)
    return () => { window.cancelAnimationFrame(raf) }
  }, [chars, caught])

  const maskUrl = `url("${skyArt(moment)}")`
  const artStyle = {
    '--nv-hero-mask': maskUrl,
  } as CSSProperties

  return (
    <div
      ref={stageRef}
      className="nv-create-intro"
      data-hero-period={moment.art}
      data-hero-energy={moment.energy}
      data-hero-slack-mode={slackMode}
      data-hero-caught={caught ? 'true' : 'false'}
      onPointerMove={(e) => {
        if (caughtRef.current || stageRef.current === null) return
        const rect = stageRef.current.getBoundingClientRect()
        pointerRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top, active: true }
      }}
      onPointerLeave={() => { pointerRef.current.active = false }}
    >
      <div className="nv-create-art" style={artStyle} aria-hidden="true" />
      <h1
        className={`nv-create-greeting nv-hero-ribbon${caught ? ' nv-hero-ribbon-caught' : ''}`}
        data-caught={caught ? 'true' : 'false'}
        onClick={() => { if (!caught) setCaught(true) }}
      >
        {chars.map((ch, idx) => (
          <span
            key={idx}
            ref={(el) => { charRefs.current[idx] = el }}
            className="nv-hero-char"
          >
            {ch === ' ' ? '\u00A0' : ch}
          </span>
        ))}
      </h1>
    </div>
  )
}
