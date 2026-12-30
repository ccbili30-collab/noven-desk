/** A saved view identifies both real works. Old receipts only recorded their names. */
export interface FrameBinding {
  readonly frame: string
  readonly source: string
  readonly frameId: string
  readonly sourceId: string
}

export type FrameSelection = Pick<FrameBinding, 'frame' | 'source'> & Partial<FrameBinding>

/** @returns Whether both identities are present or both are absent in an older receipt. */
export function isFrameSelection(value: unknown): value is FrameSelection {
  if (!value || typeof value !== 'object') return false
  const pair = value as Partial<FrameBinding>
  return typeof pair.frame === 'string' && !!pair.frame && typeof pair.source === 'string' && !!pair.source &&
    ((pair.frameId === undefined && pair.sourceId === undefined) ||
      (typeof pair.frameId === 'string' && !!pair.frameId && typeof pair.sourceId === 'string' && !!pair.sourceId))
}

/** One rectangle annotation over an image. */
export interface AnnotationRecord {
  readonly id: string
  /** Left edge, fraction of image width (0..1). */
  readonly x: number
  /** Top edge, fraction of image height (0..1). */
  readonly y: number
  /** Width, fraction of image width (0..1). */
  readonly w: number
  /** Height, fraction of image height (0..1). */
  readonly h: number
  readonly text: string
  readonly created: number
}

/** The sidecar document for one image. */
export interface AnnotationDoc {
  version: 1
  image: string
  annotations: readonly AnnotationRecord[]
}

export interface ImageAnnotations {
  readonly fileId: string
  readonly annotations: readonly AnnotationRecord[]
  readonly previous?: readonly AnnotationRecord[]
}

export type AnnotationChange =
  | { readonly kind: 'add'; readonly item: AnnotationRecord }
  | { readonly kind: 'remove'; readonly id: string }
  | { readonly kind: 'start' }
  | { readonly kind: 'restore'; readonly previous: readonly AnnotationRecord[] }
