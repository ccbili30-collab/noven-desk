import { EXTERNAL_AGENT_IDS, type ExternalAgentId } from 'noven-protocol'
export type { ExternalAgentId } from 'noven-protocol'

export function isSupportedExternalAgent(agentId: unknown): agentId is ExternalAgentId {
  return typeof agentId === 'string' && (EXTERNAL_AGENT_IDS as readonly string[]).includes(agentId)
}
