import type { Position } from './recordPosition.ts'

/** The controller keeps the only inbox and history. An executor checkpoint is private to its binding. */
export const EXTERNAL_AGENT_IDS = ['codex', 'claude', 'agy'] as const
export type ExternalAgentId = typeof EXTERNAL_AGENT_IDS[number]
export type AgentId = 'noven' | ExternalAgentId

export interface ActiveBinding {
  agentId: AgentId
  modelId?: string
}

export interface ThreadPosition {
  readonly threadId: string
  readonly count: number
  readonly digest: string
}

export interface SwitchExecutor {
  readonly sessionId: string
  readonly agentId: AgentId
  readonly modelId: string | null
}

/** Existing controller methods. Keep branded IDs, attachments and records in the host adapter. */
export interface ConversationChannel<Session extends string, Submission extends string, Part, Entry> {
  prompt(input: {
    readonly requestId: Submission
    readonly sessionId: Session
    readonly mode: 'queue' | 'steer'
    readonly content: readonly Part[]
    readonly clientTimeZone?: string
  }, signal: AbortSignal): Promise<{ readonly accepted: true }>
  page(input: {
    readonly address: { readonly kind: 'session'; readonly sessionId: Session }
    readonly throughSeq: number
    readonly beforeSeq?: number
    readonly maxMessages?: number
  }, signal: AbortSignal): Promise<{ readonly records: readonly Entry[]; readonly hasMore: boolean }>
  cancel(input: { readonly sessionId: Session }): { readonly accepted: true }
}

/** The host owns the approval prompt and aborts it with the turn. */
export interface ApprovalChannel<SessionAgent> {
  request(input: { agent: SessionAgent; toolName: string; reason: string; signal: AbortSignal }): Promise<string>
}

/** A reference to a local chat. Its history and permissions remain with its host. */
export interface LinkedChat {
  id: string
  title: string
  workspace: string
  directory: string
  agent: string
  state: string
}
/** Minimal pre-upgrade receipt, supplied once its project reopens. Never a prompt to send. */
export interface PriorReceipt {
  ticket: string
  key: string
  occurrence: number
}

/** Short summaries are shown while choosing a conversation, never stored with its link. */
export interface OriginalChoice extends LinkedChat {
  updatedAt?: number
  preview?: string
}

export interface OriginalPage {
  /** Digest of the exact host conversation, assistant, workspace and folder. */
  binding?: string
  /** Pre-upgrade receipts verified against this project's existing host order. */
  owned?: string[]
  /** The conversation still exists here, but another assistant is now in charge.
   * Read only until the author explicitly accepts a destination. */
  reconnect?: LinkedChat
  /** Stable positions for the requesting project's own receipts only. */
  confirmed?: Record<string, Position>
  limited: boolean
  state: string
  entries: { kind: string; role: string; text: string; pending: boolean; state?: string; shortened?: boolean; key?: string }[]
}

export type OriginalSubmission = { ticket: string; binding: string; queued: boolean; position: Position; checking?: true } | { refused: true }

/** A host receipt concerns this request only. Success still requires reading the reply. */
export type OriginalVerdict =
  | { status: 'success' | 'failure' | 'cancellation' | 'refused' | 'unproven' | 'fenced' }
  | { status: 'timed_out'; stage?: 'permission' | 'question' | 'queued' | 'submitted' | 'turn_running' }
