/** Shared window contracts. Paths and process configuration never come from a conversation. */
import type { Transcript } from './intelligence.ts'
import type { LinkedChat } from './conversation.ts'

/** A project can signal requests for attention without opening any message history. */
export interface ProjectInbox {
  links:LinkedChat[]
  tasks:{id:string; title:string; waiting:number}[]
}

export interface AssistantChoice {
  readonly id: string
  readonly title: string
  readonly kind: 'structured' | 'text' | 'noven'
  readonly installed: boolean
  readonly disabled: boolean
  readonly usable: boolean
}

export interface HistoryRow {
  readonly id: string
  readonly title: string
  readonly agent?: string | undefined
  readonly time: number
  readonly archived?: boolean | undefined
  readonly pin?: number | undefined
  readonly incomplete: boolean
}

export interface WaitingDraft { readonly id:string; readonly text:string; readonly referenced?:boolean }

export interface ConversationView {
  readonly rows: readonly HistoryRow[]
  readonly current?: (Transcript & { title: string; agent?: string; reportedModel?: string; archived?: boolean; drafts?: readonly WaitingDraft[] }) | undefined
  readonly running?: {
    readonly text: string
    readonly agent: string
    readonly reportedModel?: string
    readonly queued: number
    readonly queuedText?: readonly string[]
    readonly receipts?: readonly string[]
    readonly activity?: string
    readonly questions: readonly { id: string; reason: string }[]
  } | undefined
  readonly warning?: boolean
  readonly problem?: string
}
