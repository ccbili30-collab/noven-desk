import { createHash } from 'node:crypto'
import { mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isAuthorizedProjectRoot, readProjectText, registryRow, replaceProjectText, resolveAppHome } from 'noven-ledger'
import { readTranscript, type WaitingDraft, type Transcript } from 'noven-protocol'
import type { WorkHost } from 'noven-host'

export interface ProjectKey {
  readonly root: string
  readonly id: string
  readonly directoryId: string
}

export interface Conversation extends Transcript {
  readonly title: string
  readonly projectId: string
  readonly directoryId: string
  readonly drafts?: readonly WaitingDraft[]
  readonly agent?: string
  /** Descriptive only. Never forwarded as a selection for the next turn. */
  readonly reportedModel?: string
  readonly archived?: boolean
  readonly pin?: number
}

/** Resolve a verified address each time. A transcript can never grant access to a folder. */
export async function authorizeProject(host: WorkHost, root: string): Promise<ProjectKey> {
  const current = await isAuthorizedProjectRoot(host, root)
  const row = current === root ? await registryRow(root) : undefined
  if (!row?.id || !row.directoryId) throw new Error('项目已移出或原目录已变更')
  return { root, id: row.id, directoryId: row.directoryId }
}

const digest = (data: string) => createHash('sha256').update(data).digest('hex')
const directory = (project: ProjectKey) => join(resolveAppHome(), 'conversations', digest(project.id))
const pathFor = (project: ProjectKey, id: string) => join(directory(project), digest(id) + '.json')

/** A program may report a plain model identifier. Don't expose arbitrary log lines. */
export function modelName(value: unknown) {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:+/@-]{0,119}$/.test(value) ? value : undefined
}

function decode(raw: string, project: ProjectKey): Conversation {
  const data = JSON.parse(raw)
  if (data.projectId !== project.id || data.directoryId !== project.directoryId || typeof data.title !== 'string') {
    throw new Error('会话不属于这个项目')
  }
  return {
    ...readTranscript(data), projectId: data.projectId, directoryId: data.directoryId,
    ...(data.archived === true && { archived: true }), ...(Number.isSafeInteger(data.pin) && { pin: data.pin }),
    ...(Array.isArray(data.drafts) && data.drafts.length && { drafts: data.drafts.map((draft: WaitingDraft) => {
      if (typeof draft.id !== 'string' || typeof draft.text !== 'string') throw new Error('无法辨认未发送的文字。')
      return { id: draft.id, text: draft.text,...(draft.referenced===true&&{referenced:true}) }
    }) }),
    title: data.title, ...(typeof data.agent === 'string' && { agent: data.agent }),
    ...(modelName(data.reportedModel) && { reportedModel: data.reportedModel }),
  }
}

/** Read a single portable conversation and its exact write baseline. */
export async function openConversation(project: ProjectKey, id: string) {
  const raw = await readProjectText(pathFor(project, id))
  if (raw === null) return
  const conversation = decode(raw, project)
  if (conversation.sessionId !== id) throw new Error('会话记录已被替换')
  return { conversation, raw }
}

/** Compare before replacing. Never turn a concurrent change into a new assistant turn. */
export async function saveConversation(project: ProjectKey, value: Conversation, expected: string | null, authorize?: () => void): Promise<string> {
  const raw = JSON.stringify(value)
  decode(raw, project)
  await mkdir(directory(project), { recursive: true, mode: 0o700 })
  await replaceProjectText(pathFor(project, value.sessionId), expected, raw, { authorize })
  return raw
}

/** List visible conversations for one registered original, independent of installed providers. */
export async function conversationList(project: ProjectKey) {
  const dir = directory(project)
  const files = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const rows = []
  for (const file of files) {
    if (!file.isFile() || !/^[\da-f]{64}\.json$/.test(file.name)) continue
    const raw = await readProjectText(join(dir, file.name))
    if (raw === null) continue
    const item = decode(raw, project)
    if (digest(item.sessionId) + '.json' !== file.name) continue
    rows.push({ id: item.sessionId, title: item.title, agent: item.agent, archived: item.archived, pin: item.pin, incomplete: item.incomplete,
      time: item.entries.at(-1)?.time ?? item.createdAt })
  }
  return rows.sort((a, b) => (a.pin ?? Infinity) - (b.pin ?? Infinity) || b.time - a.time)
}
