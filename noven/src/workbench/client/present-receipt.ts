import { isFrameSelection, type FrameSelection } from '../types.ts'

/** Presented-artifact meta projected by `present_artifact`. */
export interface PresentedMeta extends FrameSelection {
  readonly status: string
  readonly title?: string
}

/** Narrow the durable meta payload; older sessions may lack frame fields. */
export function presentedMeta(value: unknown): PresentedMeta | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const meta = value as PresentedMeta
  return meta.status === 'presented' && isFrameSelection(meta)
    && (meta.title === undefined || typeof meta.title === 'string')
    ? meta
    : undefined
}
