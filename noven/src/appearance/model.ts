/**
 * Noven scene: three background layers, two override keys, one soundtrack
 * rule. A document stores sparse overrides for one workspace; built-in
 * presentation stays in code and never gets copied into a project.
 *
 * Resolution is two levels deep: built-in → workspace default → object
 * override. There is no unified, global, or shared layer.
 * @module noven-shell/appearance/model
 */

import type { AppearanceViewMode, SceneDocument, SceneObject, SceneSurface, SceneTrack, SessionScene } from 'noven-ledger/scene-document'
export * from 'noven-ledger/scene-document'

/** Which layer a surface belongs to. */
export type SceneLayer = 'frame' | 'canvas' | 'conversation'

/** One layer after resolution, with the scope that produced it. */
export interface ResolvedLayer {
  readonly surface: SceneSurface
  readonly from: 'workspace' | 'object'
  /** Object key present only when `from` is `object`. */
  readonly objectKey?: string
}

/** One soundtrack after resolution. */
export interface ResolvedAudio {
  readonly track: SceneTrack | null
  readonly from: 'workspace' | 'object' | 'none'
  readonly objectKey?: string
}

/** Image statistics computed once per asset: 8×8 average cells, packed `0xRRGGBB`. */
export interface AssetMetrics {
  readonly cells: readonly number[]
}

/** The resolved scene a view and the model tools consume. */
export interface SceneView {
  /** Original paths of missing assets. Stored bindings remain available for recovery. */
  readonly missingMedia?: readonly string[]
  readonly objectId?: string
  readonly defaults: SceneDocument['workspace']
  readonly version: 2
  readonly revision: number
  readonly workspaceRoot?: string
  readonly visual: {
    readonly view: AppearanceViewMode
    readonly visibility: number
  }
  readonly layers: {
    readonly frame: ResolvedLayer
    readonly canvas: ResolvedLayer
    readonly conversation: ResolvedLayer
  }
  readonly audio: ResolvedAudio
  /** Workspace entrance film path, or null when the workspace has none. */
  readonly entrance: string | null
  readonly avatar: string | null
  readonly overrides: {
    readonly tab?: SceneObject
    readonly session?: SessionScene
  }
  readonly metrics: Readonly<Record<string, AssetMetrics>>
}

/** Which object a resolution should consider. */
export interface SceneSubject {
  readonly sessionId?: string
  readonly tabPath?: string
}

function objectOf(document: SceneDocument, subject: SceneSubject): { tab?: SceneObject; session?: SessionScene } {
  return {
    ...(subject.tabPath && Object.hasOwn(document.tabs, subject.tabPath) ? { tab: document.tabs[subject.tabPath] } : {}),
    ...(!subject.sessionId || document.sessions[subject.sessionId] === undefined ? {} : { session: document.sessions[subject.sessionId] }),
  }
}

function layerOf(
  fallback: SceneSurface,
  own: SceneSurface | undefined,
  objectKey: string | undefined,
): ResolvedLayer {
  return own === undefined
    ? { surface: fallback, from: 'workspace' }
    : { surface: own, from: 'object', ...(objectKey === undefined ? {} : { objectKey }) }
}

/**
 * Resolve one workspace scene for a Session and an optional tab.
 *
 * Canvas reads the tab's own surface first, conversation reads the Session's,
 * and the soundtrack follows the same two keys with the workspace as fallback.
 * @param document - Stored sparse overrides.
 * @param subject - Session and optional workspace-relative tab path.
 * @param metrics - Stored asset statistics keyed by path.
 * @returns The resolved scene a view and the model tools consume.
 */
export function resolveScene(
  document: SceneDocument,
  subject: SceneSubject,
  metrics: Readonly<Record<string, AssetMetrics>> = {},
): SceneView {
  const { tab, session } = objectOf(document, subject)
  const tabKey = tab === undefined ? undefined : subject.tabPath
  // The audible object is the central one: a tab while the canvas is central,
  // the Session while the conversation is. The two chains never cross.
  const own = subject.tabPath === undefined ? session?.audio : tab?.audio
  const audio: ResolvedAudio = own !== undefined
    ? { track: own, from: 'object', ...(tabKey === undefined ? {} : { objectKey: tabKey }) }
    : document.workspace.audio === undefined
      ? { track: null, from: 'none' }
      : { track: document.workspace.audio, from: 'workspace' }
  return {
    version: 2,
    revision: document.revision,
    visual: document.visual,
    defaults: document.workspace,
    layers: {
      frame: layerOf(document.workspace.frame, undefined, undefined),
      canvas: layerOf(document.workspace.canvas, tab?.surface, tabKey),
      conversation: layerOf(document.workspace.conversation, session?.surface, subject.sessionId),
    },
    audio,
    entrance: document.workspace.entrance ?? null,
    avatar: session?.avatar ?? null,
    overrides: { ...(tab === undefined ? {} : { tab }), ...(session === undefined ? {} : { session }) },
    metrics,
  }
}

/** One image's readability verdict for a text region. */
export interface Legibility {
  readonly ink: 'light' | 'dark'
  /** Worst estimated contrast ratio inside the measured region. */
  readonly worst: number
  /** Veil used for this measurement, or recommended by the raw-image assessor. */
  readonly veil: number
}

/** Body text contrast target; large or bold text may settle for less. */
export const BODY_CONTRAST = 4.5

const INK = { light: [245, 248, 246], dark: [22, 24, 26] } as const
const VEIL = { light: [6, 12, 10], dark: [252, 250, 246] } as const

function toLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

type Rgb = readonly [number, number, number]

function luminance(rgb: Rgb): number {
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2])
}

function contrast(a: number, b: number): number {
  const high = Math.max(a, b)
  const low = Math.min(a, b)
  return (high + 0.05) / (low + 0.05)
}

function flattened(cells: readonly number[], dimension: number): Rgb[] {
  const fade = (channel: number) => Math.round((channel & 0xff) * (1 - dimension))
  return cells.map(cell => [fade(cell >> 16), fade(cell >> 8), fade(cell)])
}

function worstContrast(flat: readonly Rgb[], ink: 'light' | 'dark', alpha: number): number {
  const inkLuminance = luminance(INK[ink])
  const veil = VEIL[ink]
  const blend = (cell: Rgb, channel: 0 | 1 | 2) => Math.round(cell[channel] * (1 - alpha) + veil[channel] * alpha)
  let worst = Infinity
  for (const cell of flat) {
    const blended: Rgb = [blend(cell, 0), blend(cell, 1), blend(cell, 2)]
    worst = Math.min(worst, contrast(inkLuminance, luminance(blended)))
  }
  return worst
}

/**
 * Judge one fixed ink over a set of image cells.
 * @param cells - Packed average colours covering the text region.
 * @param dimension - Fade applied by the layer before any added veil.
 * @param ink - Ink family to judge.
 * @param target - Contrast target; defaults to the body threshold.
 * @returns The worst ratio before any veil and the smallest veil that reaches the target.
 */
export function legibilityFor(
  cells: readonly number[],
  dimension: number,
  ink: 'light' | 'dark',
  target = BODY_CONTRAST,
): { readonly worst: number; readonly veil: number } {
  if (cells.length === 0) return { worst: 21, veil: 0 }
  const flat = flattened(cells, dimension)
  const plain = worstContrast(flat, ink, 0)
  if (plain >= target) return { worst: plain, veil: 0 }
  for (let alpha = 0.02; alpha <= 0.6; alpha += 0.02) {
    const value = worstContrast(flat, ink, alpha)
    if (value >= target) return { worst: value, veil: Number(alpha.toFixed(2)) }
  }
  return { worst: worstContrast(flat, ink, 0.6), veil: 0.6 }
}

/**
 * Decide a text treatment for one set of image cells.
 *
 * Picks the ink that needs the least veil to reach the body target and reports
 * the resulting worst contrast. `null` means there is no image to judge.
 * @param cells - Packed average colours covering the text region.
 * @param dimension - Fade applied by the layer before any added veil.
 * @param target - Contrast target; defaults to the body threshold.
 * @returns The chosen ink, the veil needed, and the worst ratio it reaches.
 */
export function measureLegibility(
  cells: readonly number[],
  dimension = 0,
  target = BODY_CONTRAST,
): Legibility | null {
  if (cells.length === 0) return null
  const light = { ink: 'light' as const, ...legibilityFor(cells, dimension, 'light', target) }
  const dark = { ink: 'dark' as const, ...legibilityFor(cells, dimension, 'dark', target) }
  if (light.veil !== dark.veil) return light.veil < dark.veil ? light : dark
  return light.worst >= dark.worst ? light : dark
}

/**
 * [设计意图] 用户、文字绘制和管家共享同一个判断。读数按实际遮罩、调暗和手选字色
 * 估算最弱区域的对比度。原图上建议的最小遮罩不能假冒用户已经选择的效果。
 * @returns The applied veil, ink and estimated worst contrast for a decorated surface.
 */
export function surfaceLegibility(surface: SceneSurface, metrics?: AssetMetrics) {
  const image = surface.kind === 'image' ? surface : undefined
  const veil = image?.veil ?? 0.6
  const dim = image?.dim ?? 0
  const cells = metrics?.cells
  const locked = image?.ink === 'light' || image?.ink === 'dark' ? image.ink : undefined
  if (!cells?.length) return { ink: locked ?? 'dark' as const, veil, worst: null }
  const scores = { light: Infinity, dark: Infinity }
  const channel = (bits: number) => Math.round((bits & 0xff) * (1 - dim) * (1 - veil) + 255 * veil)
  for (const cell of cells) {
    const background = luminance([channel(cell >> 16), channel(cell >> 8), channel(cell)])
    for (const ink of ['light', 'dark'] as const) {
      scores[ink] = Math.min(scores[ink], contrast(luminance(INK[ink]), background))
    }
  }
  const ink = locked ?? (scores.dark >= scores.light ? 'dark' as const : 'light' as const)
  return { ink, veil, worst: scores[ink] }
}
