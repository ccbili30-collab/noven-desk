import { createContext, type MutableRefObject } from 'react'

export type PendingEditor = MutableRefObject<((intent?: 'preview') => Promise<boolean>) | null>

/** Every editor registers with its own desktop, including when two sessions are visible. */
export const CardHost = createContext<{
  importing: Set<Promise<void>>
  pendingEditor: PendingEditor
  directoryId?: string | undefined
  refresh: (fileId: string) => void
} | null>(null)

/** The focus title bar owns window controls, the open document supplies only relevant actions. */
export const CardBar = createContext<HTMLElement | null>(null)

/** Shared design stays outside the editable source, across every placement. */
export const CardDesign = createContext('')
