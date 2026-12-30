/** The canvas receives only the changes attributed to the current project. */
import type { AiActiveOp, AiSettledResult } from '../spatial-activity.ts'
export type { AiActiveOp, AiSettledResult, AiSpatialDelta } from '../spatial-activity.ts'

/** Live edits and the most recent successful action on the canvas. */
export interface AiEditsSnapshot {
  readonly activeOps: readonly AiActiveOp[]
  readonly lastResult: AiSettledResult | null
}

export const EMPTY_AI_EDITS: AiEditsSnapshot = {
  activeOps: [],
  lastResult: null,
}
