/**
 * Adapted from stablyai/orca at 6c21a7f1b26fa222553c9dbaffd73342982b6369.
 * Copyright (c) 2026 Lovecast Inc. MIT. See licenses/Orca.txt.
 */
import { evaluateRuntimeCompat } from './compat.ts'
import type { ThreadPosition } from './conversation.ts'

/** These versions describe the Noven adapter boundary, not a third-party program's release number. */
export interface ProtocolRange {
  readonly version: number
  readonly minimum: number
}

export const EXECUTOR_PROTOCOL: ProtocolRange = Object.freeze({ version: 1, minimum: 1 })

/** The only optional operation currently used by the host is private-thread continuation. */
export interface ExecutorAdapter<Input, Execution> {
  start(input: Input): Execution
  resume?(input: Input, position: ThreadPosition): Execution
}

export interface ExecutorDefinition {
  readonly agent: string
  readonly protocol: ProtocolRange
  readonly capabilities: { readonly resume: boolean }
}

export interface ExecutorRegistration<Input, Execution> {
  readonly definition: ExecutorDefinition
  readonly adapter: ExecutorAdapter<Input, Execution>
}

function checkRange(peer: ProtocolRange): void {
  if (!Number.isSafeInteger(peer.version) || !Number.isSafeInteger(peer.minimum)
    || peer.minimum < 1 || peer.version < peer.minimum) throw new Error('Invalid executor protocol range')
}

// src/main/native-chat/agent-session-wire/providers/structured-agent-registry.ts
// Adaptation: validate our actual start/resume operations and the protocol range before publishing.
export class ExecutorRegistry<Input, Execution> {
  private readonly byAgent: ReadonlyMap<string, ExecutorRegistration<Input, Execution>>

  constructor(registrations: readonly ExecutorRegistration<Input, Execution>[], host = EXECUTOR_PROTOCOL) {
    checkRange(host)
    const byAgent = new Map<string, ExecutorRegistration<Input, Execution>>()
    for (const registration of registrations) {
      const { agent, capabilities, protocol } = registration.definition
      if (typeof agent !== 'string' || !agent.trim() || agent !== agent.trim()) throw new Error('Missing executor identity')
      if (byAgent.has(agent)) {
        throw new Error(`structured agent ${agent} is registered twice`)
      }
      checkRange(protocol)
      const verdict = evaluateRuntimeCompat({
        clientProtocolVersion: host.version,
        minCompatibleServerProtocolVersion: host.minimum,
        serverProtocolVersion: protocol.version,
        serverMinCompatibleClientProtocolVersion: protocol.minimum,
      })
      if (verdict.kind === 'blocked') throw new Error(`Incompatible executor ${agent}: ${verdict.reason}`)
      if (typeof capabilities?.resume !== 'boolean') throw new Error('Invalid executor capabilities')
      const required = capabilities.resume ? ['start', 'resume'] as const : ['start'] as const
      const missing = required.find(method => typeof registration.adapter[method] !== 'function')
      if (missing) throw new Error(`structured agent ${agent} declares a capability its adapter has no ${missing} for`)
      const { adapter } = registration
      const resume = capabilities.resume ? adapter.resume?.bind(adapter) : undefined
      byAgent.set(agent, {
        definition: { agent, protocol: { ...protocol }, capabilities: { ...capabilities } },
        adapter: { start: adapter.start.bind(adapter), ...(resume && { resume }) },
      })
    }
    this.byAgent = byAgent
  }

  /**
   * @param agent Selected identity. An unknown executor is never replaced with a default.
   * @param input One turn owned by the conversation.
   * @param position A private continuation marker from the same binding.
   * @returns A single pinned execution for this turn.
   */
  select(agent: string, input: Input, position?: ThreadPosition): Execution {
    const registration = this.byAgent.get(agent)
    if (!registration) throw new Error(`Unknown executor: ${agent}`)
    if (position) {
      if (!registration.adapter.resume) throw new Error(`Executor ${agent} does not support resume`)
      return registration.adapter.resume(input, position)
    }
    return registration.adapter.start(input)
  }
}
