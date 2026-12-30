import { createContext } from 'react'
import type { EntryRun } from 'noven-protocol'

export type RunFocus = Pick<EntryRun, 'tree' | 'id'> & { root: string }
export const DeskActivity = createContext<
  | {
      entries: EntryRun[]
      revision: number
      eventCursor: number
      refresh: () => void
      show: (run: RunFocus) => void
    }
  | undefined
>(undefined)
