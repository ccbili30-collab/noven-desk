/**
 * 诺文电脑端外观与阅读偏好引擎（1:1 对齐 `mobile/new-mobile/chat-web/`）：
 *
 * - 纸面风格：纯净白 (`pure-white`) / 暖纸 (`warm-paper`)
 * - 主题强调色：默认清透薄荷 (`mint`) / 自由色盘 (`custom`, `--nv-custom-accent`)
 * - 阅读排版：字体 (`sans` / `serif` / `kai`)、字号 (`sm` / `md` / `lg`)、行距、字距
 * - 所有色值单源来自 `palettes.json` 与 `styles/tokens.ts`，零硬编码色值。
 * @module noven-shell/client/palettes
 */
import { useSyncExternalStore } from 'react'
import tokenDefaults from './palettes.json' with { type: 'json' }

export type VisualStyle = 'pure-white' | 'warm-paper'
export type AccentPreset = 'mint' | 'custom'
export type ReadingFont = 'sans' | 'serif' | 'kai'
export type ReadingSize = 'sm' | 'md' | 'lg'

export interface DisplayPreferences {
  readonly visualStyle: VisualStyle
  readonly softenAccents: boolean
  readonly accentPreset: AccentPreset
  readonly customAccentHex: string
  readonly fontFamily: ReadingFont
  readonly fontSize: ReadingSize
  readonly lineSpacing: number
  readonly letterSpacing: number
}

export const DEFAULT_MINT_HEX: string = tokenDefaults.defaultMintHex

export const DEFAULT_DISPLAY_PREFS: DisplayPreferences = {
  visualStyle: 'pure-white',
  softenAccents: false,
  accentPreset: 'mint',
  customAccentHex: DEFAULT_MINT_HEX,
  fontFamily: 'sans',
  fontSize: 'md',
  lineSpacing: 1.74,
  letterSpacing: 0.01,
}

const STORAGE_KEY = 'noven:display-prefs-v1'
const HEX_RE = /^#[0-9a-fA-F]{6}$/

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function sanitizeDisplayPrefs(raw: Partial<DisplayPreferences> | null | undefined): DisplayPreferences {
  const input = raw ?? {}
  const visualStyle: VisualStyle = input.visualStyle === 'warm-paper' ? 'warm-paper' : 'pure-white'
  const rawHex = typeof input.customAccentHex === 'string' && HEX_RE.test(input.customAccentHex.trim())
    ? input.customAccentHex.trim().toUpperCase()
    : DEFAULT_MINT_HEX
  const isCustom = input.accentPreset === 'custom' && rawHex !== DEFAULT_MINT_HEX.toUpperCase()
  const fontFamily: ReadingFont = input.fontFamily === 'serif' || input.fontFamily === 'kai' ? input.fontFamily : 'sans'
  const fontSize: ReadingSize = input.fontSize === 'sm' || input.fontSize === 'lg' ? input.fontSize : 'md'
  return {
    visualStyle,
    softenAccents: input.softenAccents === true,
    accentPreset: isCustom ? 'custom' : 'mint',
    customAccentHex: isCustom ? rawHex : DEFAULT_MINT_HEX,
    fontFamily,
    fontSize,
    lineSpacing: Math.round(clampNumber(Number(input.lineSpacing), 1.4, 2.2, DEFAULT_DISPLAY_PREFS.lineSpacing) * 100) / 100,
    letterSpacing: Math.round(clampNumber(Number(input.letterSpacing), -0.02, 0.12, DEFAULT_DISPLAY_PREFS.letterSpacing) * 1000) / 1000,
  }
}

const listeners = new Set<() => void>()
let currentPrefs: DisplayPreferences = readStoredPrefs()

function readStoredPrefs(): DisplayPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_DISPLAY_PREFS
    return sanitizeDisplayPrefs(JSON.parse(raw) as Partial<DisplayPreferences>)
  } catch {
    return DEFAULT_DISPLAY_PREFS
  }
}

function applyToDom(prefs: DisplayPreferences): void {
  const root = globalThis.document?.documentElement
  if (!root) return
  if (prefs.visualStyle === 'warm-paper') root.setAttribute('data-noven-style', 'warm-paper')
  else root.removeAttribute('data-noven-style')

  root.toggleAttribute('data-noven-soften', prefs.softenAccents)
  if (prefs.accentPreset === 'custom') {
    root.setAttribute('data-noven-accent', 'custom')
    root.style.setProperty('--nv-custom-accent', prefs.customAccentHex)
  } else {
    root.removeAttribute('data-noven-accent')
    root.style.removeProperty('--nv-custom-accent')
  }

  root.setAttribute('data-noven-font', prefs.fontFamily)
  root.setAttribute('data-noven-size', prefs.fontSize)
  root.style.setProperty('--nv-reading-leading', String(prefs.lineSpacing))
  root.style.setProperty('--nv-reading-tracking', `${prefs.letterSpacing}em`)
}

export function initNovenPalette(): void {
  currentPrefs = readStoredPrefs()
  applyToDom(currentPrefs)
}

export function getDisplayPrefs(): DisplayPreferences {
  return currentPrefs
}

export function updateDisplayPrefs(patch: Partial<DisplayPreferences>): void {
  const next = sanitizeDisplayPrefs({ ...currentPrefs, ...patch })
  currentPrefs = next
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage failure
  }
  applyToDom(next)
  for (const fn of listeners) fn()
}

export function resetDisplayPrefs(): void {
  currentPrefs = DEFAULT_DISPLAY_PREFS
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
  applyToDom(DEFAULT_DISPLAY_PREFS)
  for (const fn of listeners) fn()
}

export function subscribeDisplayPreferences(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useDisplayPrefs(): DisplayPreferences {
  return useSyncExternalStore(subscribeDisplayPreferences, getDisplayPrefs, () => DEFAULT_DISPLAY_PREFS)
}
