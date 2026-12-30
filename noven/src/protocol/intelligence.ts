/** The work host knows neither session storage nor the selected model. */
import { textDigest } from './text-digest.ts'
import { referenceLimit } from './workspace-reference.ts'
import type { SubmittedWorkspace, TeamEndpoint } from './delegation.ts'

/** Visible history is portable. An attachment reference alone never authorizes a read. */
export interface TranscriptEntry {
  readonly seq: number
  readonly time: number
  readonly role: 'user' | 'assistant' | 'receipt'
  readonly text: string
  /** Display-only locations. Never reused as a grant or a selection in later turns. */
  readonly references?: readonly {
    label: string
    path?: string
    room?: string
    desk?: string
    fileId?: string
    folder?: boolean
    deskId?: string
    stickerId?: string
    roomId?: string
    targetId?: string
    webKey?: string
    unavailable?: boolean
  }[]
  readonly attachments: readonly { readonly id: string; readonly mediaType: string; readonly name?: string }[]
}

/** No runtime identifiers, pending commands, credentials or resumable permissions. */
export interface Transcript {
  readonly version: 1
  readonly sessionId: string
  readonly createdAt: number
  readonly through: number
  readonly entries: readonly TranscriptEntry[]
  readonly incomplete: boolean
}

/** Features a conversation provider can expose to its host. */
export const INTELLIGENCE_FEATURES = [
  'models', 'permissions', 'approval', 'skills', 'commands', 'subagents', 'tools', 'questions', 'references',
  'attachments', 'rewind', 'greeting',
] as const
/** One advertised conversation capability. */
export type IntelligenceFeature = typeof INTELLIGENCE_FEATURES[number]

/** Current and scheduled work considered before shutdown. */
export interface TaskState {
  /** Includes queued submissions and work waiting for an answer or approval. */
  readonly activeTasks: boolean
  readonly scheduledTasks: boolean
  /** Local session identifiers for host jobs and calendar checks, never message content. */
  readonly sessionIds?: readonly string[]
}

/** Host-side capabilities. The project service must revalidate the returned location. */
export interface Intelligence {
  readonly version: 1
  readonly ready: boolean
  readonly taskState: TaskState
  readonly features?: readonly IntelligenceFeature[]
  projectOf(sessionId: string): Promise<string | undefined>
  transcript(sessionId: string, signal?: AbortSignal): Promise<Transcript | undefined>
  finishTeam?(sessionId: string): Promise<void>
  team?(sessionId: string, report: (runId: string, message: string) => void): TeamEndpoint | undefined
  submitted?(sessionId: string): SubmittedWorkspace | undefined
  report?(sessionId: string, summary: string): void
}

const owners = new WeakMap<object, Intelligence>()

/** Register for one host lifetime. Two providers must never accept the same command.
 * @param host The application that owns the current sessions.
 * @param service The sole conversation service.
 * @returns A disposer bound to this exact registration.
 */
export function registerIntelligence(host: object, service: Intelligence): () => void {
  if (service.version !== 1 || typeof service.projectOf !== 'function' || typeof service.transcript !== 'function') {
    throw new Error('Incompatible intelligence provider')
  }
  if (owners.has(host)) throw new Error('Intelligence already registered')
  owners.set(host, service)
  return () => { if (owners.get(host) === service) owners.delete(host) }
}

/** Read the currently mounted provider.
 * @param host Application that issued the request.
 * @returns Its conversation service, absent in manual creation mode.
 */
export function intelligenceFor(host: object): Intelligence | undefined {
  return owners.get(host)
}

function invalid(): never {
  throw new TypeError('Invalid conversation transcript')
}

function fields(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid()
  return input as Record<string, unknown>
}

function ordinal(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid()
}

function identifier(value: unknown): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : invalid()
}

// A portable entry must identify a shortcut without copying its private URL.
export const webReferenceKey = textDigest

/** Compare overlapping pages without persisting a second conversation. */
export const originalMessageKey = (role: string, text: string) => textDigest(JSON.stringify([role, text.trim()]))

export function transcriptReference(raw: unknown) {
  const ref = fields(raw)
  const strings = ['path', 'room', 'desk', 'fileId', 'deskId', 'stickerId', 'roomId', 'targetId']
  return {
    label: identifier(ref.label), ...(ref.folder === true && {folder: true}),
    ...(ref.unavailable === true && {unavailable: true}),
    ...(typeof ref.webKey === 'string' && /^[a-f0-9]{64}$/.test(ref.webKey) && { webKey: ref.webKey }),
    ...Object.fromEntries(strings.flatMap(name => {
      const value = ref[name]
      return typeof value === 'string' && value ? [[name, value]] : []
    })),
  }
}

/** Reconstruct only display data, even if the previous provider included extra fields.
 * @param input Untrusted portable history from a previous provider.
 * @returns Validated display data without any execution grants.
 */
export function readTranscript(input: unknown): Transcript {
  const value = fields(input)
  if (value.version !== 1 || !Array.isArray(value.entries) || typeof value.incomplete !== 'boolean') return invalid()
  const through = value.through === -1 ? -1 : ordinal(value.through)
  let last = -1
  const entries = value.entries.map((entry: unknown): TranscriptEntry => {
    const row = fields(entry)
    const seq = ordinal(row.seq)
    if (seq <= last || seq > through || typeof row.text !== 'string' || !Array.isArray(row.attachments)) return invalid()
    last = seq
    const role = row.role
    if (role !== 'user' && role !== 'assistant' && role !== 'receipt') return invalid()
    const attachments = row.attachments.map((item: unknown) => {
      const ref = fields(item)
      return { id: identifier(ref.id), mediaType: identifier(ref.mediaType),
        ...(typeof ref.name === 'string' && ref.name && { name: ref.name.slice(0, 255) }) }
    })
    const references = Array.isArray(row.references)
      ? row.references.slice(0, referenceLimit).map(transcriptReference) : []
    return { seq, role, time: ordinal(row.time), text: row.text, attachments, ...(references.length && { references }) }
  })
  return {
    version: 1, sessionId: identifier(value.sessionId), createdAt: ordinal(value.createdAt),
    through, entries, incomplete: value.incomplete,
  }
}
