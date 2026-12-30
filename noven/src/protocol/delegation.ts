/** Host-owned, revocable grants. Only the reference data travels with the user's instruction. */
import type { WorkspaceReference } from './works.ts'

/** Captured project context that follows a queued request. */
export interface SubmittedWorkspace {
  readonly refs: readonly WorkspaceReference[]
  readonly fresh: boolean
}

/** Submitted context with the host and any remaining write permission. */
export interface WorkspaceRequest {
  readonly host?: object
  readonly refs?: readonly WorkspaceReference[]
  /** Paths before selection validation. Never used for access or persisted with the project. */
  readonly submitted?: readonly WorkspaceReference[]
  readonly authorized?: () => boolean | Promise<boolean>
}

/** Tool bound by the host to exactly one lifetime. The model never specifies its authority. */
export interface ScopedToolEndpoint {
  readonly definition: { name: string; description: string; inputSchema: object }
  execute(input: Record<string, unknown>, signal: AbortSignal): Promise<object>
}

/** Coordination belongs exclusively to a foreground executor. */
export interface TeamEndpoint extends ScopedToolEndpoint {
  join(): Promise<void>
  close(): Promise<void>
}

/** Live write policy for one project-bound bridge grant. */
export interface SpatialBridgeGrantOptions {
  readonly team?: TeamEndpoint
  readonly document?: ScopedToolEndpoint
  /** Local observer of acknowledged writes. Not part of the bridge token or tool arguments. */
  readonly saved?: (name: string, receipt: Record<string, unknown>) => void
  /** A refused or unsuccessful mutation is reported even if the program returns a normal answer. */
  readonly failed?: (name: string, body: Record<string, unknown>, reason: 'denied' | 'conflict' | 'failed') => void
  readonly canWrite?: () => boolean
  /** A headless executor may delegate each requested mutation to the session's approval service. */
  readonly requestWrite?: (name: string, input: Record<string, unknown>, signal: AbortSignal) => Promise<boolean>
  readonly refs?: readonly WorkspaceReference[]
  readonly sessionId?: string
}
/** A single revocable project grant. Closing waits for all admitted operations. */
export interface BridgeGrant extends SpatialBridgeGrantOptions {
  readonly root: string
  readonly path: string
  readonly canWrite: () => boolean
  readonly signal: AbortSignal
  enter(): () => void
  revoke(): void
  close(): Promise<void>
}
