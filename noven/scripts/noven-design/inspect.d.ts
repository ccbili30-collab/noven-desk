export interface NovenDesignInspectResult {
  version: number
  viewport: [number, number]
  rows: number
  total: number
  items: Array<{ index: number; x: number; y: number; width: number; height: number; misses?: number[] }>
  toggles: Array<{ index: number; anchorOk: boolean; reversibleOk: boolean; dx: number; dy: number; maxDelta: number }>
  issues: Array<Record<string, unknown>>
}

export interface NovenDesignInspector {
  (target?: Document | Element, options?: Record<string, unknown>): NovenDesignInspectResult
  checkAnchorShift: (anchor: Element, options?: { tolerance?: number; axis?: 'x' | 'y' | 'both'; restore?: boolean }) => Record<string, unknown>
  checkToggleReversible: (button: Element, options?: { panel?: Element | null }) => Record<string, unknown>
  checkFloatingIslands: (target?: Document | Element, options?: { row?: string }) => Record<string, unknown>
}

declare global {
  interface Window {
    NovenDesign?: {
      inspect?: NovenDesignInspector
      issueNames?: Readonly<Record<string, string>>
    }
  }
}
