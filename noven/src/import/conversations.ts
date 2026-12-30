/**
 * [设计意图] 旧工作室只读交接。只承认原侧栏指向、会话头与实际目录三者一致的用户会话。
 * 读取一个完整记录后才写可见文字，服务会话、授权、工具参数和未发送的消息永远不导入。
 * 旧资料可完整移走。再次启动只读诺文自己的记录，不覆盖之后续写的对话。
 */
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { checkedDirectory, readProjectText, replaceProjectText, resolveAppHome } from 'noven-ledger'
import { previousProjects } from '../ledger/registry.ts'
import { promptText, workspaceReferences, readTranscript, type TranscriptEntry } from 'noven-protocol'
import { storeAttachment } from '../intelligence/history/attachments.ts'
import { scanZstdFrames } from './frames.ts'
import { openConversation, saveConversation, type Conversation, type ProjectKey } from '../intelligence/history/store.ts'

import { previousHome } from './projects.ts'

interface LogEvent {
  readonly type: string
  readonly time: number
  readonly seq: number
  readonly sourceEventSeqs?: number[]
  readonly surfaceOp?: { readonly op: string } | 'append'
  readonly data: {
    readonly inserted?: unknown[]
    readonly removedCount?: number
    readonly reason?: {kind?: string}
    readonly title?: string
    readonly summary?: string
    readonly message?: Message
  } & Partial<Message>
}

interface Message {
  readonly role: string
  readonly source?: { readonly kind?: string }
  readonly content: readonly { type: string; text?: string; attachment?: { attachmentId: string; mediaType: string; name?: string } }[]
}

function display(project: ProjectKey, id: string, lines: string[], broken: boolean): Conversation | undefined {
  const header = JSON.parse(lines.shift() ?? '{}')
  if (header.type !== 'session' || header.id !== id || header.cwd !== project.root || header.origin === 'service' ||
    header.origin === 'subagent' || header.delegationDepth > 0) return
  const events: LogEvent[] = lines.map(line => JSON.parse(line))
  const hidden = events.flatMap(event => {
    const span = event.sourceEventSeqs
    if (event.type !== 'user/message' || event.data?.source?.kind !== 'user' || !span?.length ||
        event.surfaceOp === 'append' || event.surfaceOp?.op !== 'replace') return []
    return [{ start: Math.min(...span), end: Math.max(...span) }]
  })
  const entries: TranscriptEntry[] = []
  let title = ''
  let interrupted = false
  let queued = 0
  for (const { type, data, time, seq } of events) {
    if (type === 'session/title' && typeof data.title === 'string') title = data.title
    if (type === 'agent/inbox/spliced') queued += (data.inserted?.length ?? 0) - (data.removedCount ?? 0)
    if (type === 'turn/start') interrupted = true
    if (type === 'turn/end') interrupted = data.reason?.kind !== 'completed'
    if (hidden.some(range => seq >= range.start && seq <= range.end)) continue
    if (type === 'noven/action-report' && typeof data.summary === 'string') {
      entries.push({ time, seq, role: 'receipt', text: data.summary, attachments: [] })
    }
    const msg = type === 'user/message' ? data : type === 'assistant/message' ? data.message : undefined
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant') || (msg.role === 'user' && msg.source?.kind !== 'user')) continue
    const content = msg.content ?? []
    const raw = content.filter(part => part.type === 'text').map(part => part.text).join('')
    const text = msg.role === 'user' ? promptText(raw) : raw
    const attachments = content.flatMap(part => {
      if (msg.role !== 'user' || (part.type !== 'file' && part.type !== 'image') || !part.attachment) return []
      return [{ id: part.attachment.attachmentId, mediaType: part.type === 'image' ? part.attachment.mediaType : 'application/octet-stream',
        ...(part.attachment.name && { name: part.attachment.name }) }]
    })
    const references = msg.role === 'user' ? workspaceReferences(raw) : []
    if (text || attachments.length || references.length) entries.push({ time, seq, role: msg.role, text, attachments, references })
  }
  if (!entries.length) return
  return {
    ...readTranscript({ version: 1, sessionId: id, createdAt: header.createdAt, through: events.at(-1)?.seq ?? -1,
      entries, incomplete: broken || interrupted || queued !== 0 }),
    title: title || entries[0]!.text.slice(0, 50), projectId: project.id, directoryId: project.directoryId,
  }
}

type ImportKey = ProjectKey & { archived: boolean; pin: number }

async function transfer(file: string, project: ImportKey, id: string, agent: string): Promise<boolean> {
  if (await openConversation(project, id)) return false
  const info = await lstat(file)
  if (!info.isFile() || info.size > 128 * 1024 * 1024) throw new Error('会话文件无法安全读取')
  const raw = await readFile(file)
  const packed = file.endsWith('.zstd')
  const { frames, tornStart } = packed ? scanZstdFrames(raw) : { frames: [{ start: 0, end: raw.length }], tornStart: undefined }
  let remaining = 192 * 1024 * 1024
  const data = frames.map(({ start, end }) => {
    const block = raw.subarray(start, end)
    const part = packed ? zstdDecompressSync(block, { maxOutputLength: remaining }) : block
    remaining -= part.length
    return part
  })
  const value = display(project, id, Buffer.concat(data).toString('utf8').split('\n').filter(Boolean), tornStart !== undefined)
  if (value) await saveConversation(project, {
    ...value, agent, ...(project.archived && { archived: true }), ...(project.pin >= 0 && { pin: project.pin }),
  }, null)
  return !!value
}

/** Import visible messages without launching any old service or writing into its profile. */
export async function restoreConversations() {
  const home = previousHome()
  if (!home) return
  const marker = join(resolveAppHome(), 'conversation-import.json')
  const done = await readProjectText(marker)
  if (done && JSON.parse(done).attachments === true) return
  const wanted = new Map<string, ImportKey>()
  for (const item of await previousProjects()) {
    const { root, id, directoryId } = item
    if (id && directoryId) for (const sid of item.legacySessions ?? []) wanted.set(sid, {
      root, id, directoryId, archived: !!item.archivedSessions?.includes(sid), pin: item.pinnedSessions?.indexOf(sid) ?? -1,
    })
  }
  if (!wanted.size) return
  // The previous desktop kept the choice in either the application library or the agent profile.
  const choices = await Promise.all([resolveAppHome(), home].map(async root => {
    try {
      const file = await readProjectText(join(root, 'noven-external-agents.json'))
      return file ? JSON.parse(file) : undefined
    } catch { return }
  }))
  const old = choices.find(value => value && typeof value === 'object') ?? {}
  const selected = (id: string) => {
    const choice = old.active?.[id] ?? (old.active?.agentId ? old.active : old.default ?? old.global)
    return ['agy', 'claude', 'codex'].includes(choice?.agentId) ? choice.agentId : 'dsh'
  }
  const sessions = join(home, 'sessions')
  const groups = await readdir(sessions, { withFileTypes: true })
  let copied = 0
  let failed = 0
  const imported = new Set<string>()
  for (const group of groups) {
    if (!group.isDirectory()) continue
    const folder = join(sessions, group.name)
    for (const entity of await readdir(folder, { withFileTypes: true })) {
      const project = wanted.get(entity.name)
      if (!entity.isDirectory() || !project) continue
      const dir = join(folder, entity.name)
      const name = (await readdir(dir)).filter(n => /^session\.v4\.jsonl(?:\.zstd)?$/.test(n)).sort().at(-1)
      if (!name) continue
      try {
        if (await transfer(join(dir, name), project, entity.name, selected(entity.name))) copied++
        const row = await openConversation(project, entity.name)
        for (const ref of row?.conversation.entries.flatMap(entry => entry.attachments) ?? []) {
          if (imported.has(ref.id)) continue
          try {
            await storeAttachment(ref, async () => {
              const hash = ref.id.slice(7)
              const kind = ref.mediaType.startsWith('image/') ? 'objects' : 'file-objects'
              const bucket = await checkedDirectory(home, ['attachments', 'v1', kind, hash.slice(0, 2)])
              return join(bucket, hash)
            })
            imported.add(ref.id)
          } catch { failed++ }
        }
        wanted.delete(entity.name)
      } catch { failed++ }
    }
  }
  const result = { copied, failed, unavailable: wanted.size }
  if (!wanted.size && !failed) {
    await replaceProjectText(marker, done, JSON.stringify({ ...result, attachments: true, stored: imported.size }))
  }
  return result
}
