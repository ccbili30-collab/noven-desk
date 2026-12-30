import type { CaptureRegion } from '../../spatial-activity.ts'

export interface ViewfinderBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Clamp a capture target rect inside the visible canvas viewport without shrinking below 24px. */
export function clampViewfinderBox(
  raw: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number }
): ViewfinderBox | null {
  const vw = viewport.width
  const vh = viewport.height
  if (!Number.isFinite(vw) || !Number.isFinite(vh) || vw <= 0 || vh <= 0) return null
  const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value))
  const left = clamp(Math.round(raw.left), 2, Math.max(2, vw - 24))
  const top = clamp(Math.round(raw.top), 2, Math.max(2, vh - 24))
  const width = clamp(Math.round(raw.width), 24, Math.max(24, vw - left - 2))
  const height = clamp(Math.round(raw.height), 24, Math.max(24, vh - top - 2))
  return { left, top, width, height }
}

/** Resolve the capture viewfinder box and label from an explicit region, target sticker, or stage fallback. */
export function resolveCaptureViewfinder(input: {
  readonly region?: CaptureRegion | null
  readonly sticker?: { readonly rect: ViewfinderBox; readonly title?: string; readonly path?: string } | null
  readonly stage: ViewfinderBox
  readonly activeCap?: string
  readonly viewport: { readonly width: number; readonly height: number }
}): { readonly box: ViewfinderBox; readonly label: string } | null {
  if (
    input.region &&
    Number.isFinite(input.region.x) &&
    Number.isFinite(input.region.y) &&
    Number.isFinite(input.region.width) &&
    Number.isFinite(input.region.height) &&
    input.region.width > 0 &&
    input.region.height > 0
  ) {
    const box = clampViewfinderBox(
      {
        left: input.region.x,
        top: input.region.y,
        width: input.region.width,
        height: input.region.height
      },
      input.viewport
    )
    if (!box) return null
    return { box, label: `${Math.round(input.region.width)} × ${Math.round(input.region.height)}` }
  }
  if (input.sticker && input.sticker.rect.width > 0 && input.sticker.rect.height > 0) {
    const box = clampViewfinderBox(input.sticker.rect, input.viewport)
    if (!box) return null
    const name = input.sticker.title || input.sticker.path?.split('/').pop() || input.activeCap || 'Canvas capture'
    return { box, label: name.slice(0, 64) }
  }
  const box = clampViewfinderBox(
    {
      left: input.stage.left + 8,
      top: input.stage.top + 8,
      width: Math.max(24, input.stage.width - 16),
      height: Math.max(24, input.stage.height - 16)
    },
    input.viewport
  )
  if (!box) return null
  return { box, label: (input.activeCap || 'Canvas').slice(0, 64) }
}
