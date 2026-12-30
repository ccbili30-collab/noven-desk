import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { lstat, readFile } from 'node:fs/promises'
import { checkedDirectory, createProjectBytes, entryInfo, resolveAppHome } from 'noven-ledger'
import type { TranscriptEntry } from 'noven-protocol'
import { openConversation, type ProjectKey } from './store.ts'

type Attachment = TranscriptEntry['attachments'][number]

function digest(id: string) {
  const match = /^sha256:([0-9a-f]{64})$/.exec(id)
  if (!match) throw new Error('无法核实附件编号。')
  return match[1]!
}

async function verified(file: string, hash: string) {
  const info = await lstat(file)
  if (!info.isFile() || info.size > 192 * 1024 * 1024) throw new Error('附件无法读取，原件已保留。')
  const bytes = await readFile(file)
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('附件与原记录不符。')
  return bytes
}

async function location(hash: string, create = false) {
  return join(await checkedDirectory(resolveAppHome(), ['attachments', hash.slice(0, 2)], create), hash)
}

/** Import only the content actually cited by a visible message. Never resolve a filename from a message. */
export async function storeAttachment(ref: Attachment, source: () => Promise<string>) {
  const hash = digest(ref.id)
  const path = await location(hash, true)
  if (await entryInfo(path)) { await verified(path, hash); return }
  const data = await verified(await source(), hash)
  await createProjectBytes(path, data)
}

/** A content digest by itself never grants permission to open an attachment. */
export async function openAttachment(project: ProjectKey, sessionId: string, id: string) {
  const source = await openConversation(project, sessionId)
  const ref = source?.conversation.entries.flatMap(item => item.attachments).find(item => item.id === id)
  if (!ref) throw new Error('这个对话未引用该附件。')
  const hash = digest(id)
  const bytes = await verified(await location(hash), hash)
  const mime = /^image\/(?:png|jpeg|gif|webp)$/.test(ref.mediaType) ? ref.mediaType : 'application/octet-stream'
  return new Response(new Uint8Array(bytes), { headers: {
    'content-type': mime, 'content-disposition': 'attachment', 'content-security-policy': "default-src 'none'",
  } })
}
