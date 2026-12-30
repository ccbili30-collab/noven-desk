import { isExecutable } from './cli/binaries.ts'
import type { WorkHost } from 'noven-host'
import { withStorageQueue } from 'noven-ledger'
import { submittedReferences } from './submitted-references.ts'
import { openAttachment } from './history/attachments.ts'
import { authorizeProject, conversationList } from './history/store.ts'
import { installed, configure, discover, isPreset } from './providers.ts'
import type { conversations } from './conversations.ts'

const field = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw new Error('请求信息不完整。')
  return value
}

/** Load process runners only for explicit use. A reader can browse previous conversations with no agents. */
export type SelectProgram = (preset?: string) => Promise<string | undefined>
export function assistantInterface(ctx: WorkHost, notify: (key: string) => void, recovery: Promise<{ failed: number; unavailable?: number } | undefined>,
  choose?: SelectProgram) {
  let opened: Promise<ReturnType<typeof conversations>> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  let activity='[]'
  const changed = () => {
    if (timer || closed) return
    timer = setTimeout(() => {
      timer = undefined
      notify('assistant')
      void opened?.then(runtime=>{
        const next=JSON.stringify(runtime.activity())
        if(next!==activity && !closed) {
          activity=next
          notify('assistant-inbox')
        }
      })
    }, 70)
  }
  async function service() {
    if (closed) throw new Error('诺文正在退出。')
    return opened ??= import('./conversations.ts').then(module => module.conversations(ctx, changed))
  }
  async function operate(body: Record<string, unknown>) {
    if (closed) throw new Error('诺文正在退出。')
    const op = field(body.op)
    if (op === 'state') {
      const providers = await Promise.all((await installed()).map(async ({ id, title, kind, disabled, command }) =>
        ({ id, title, kind, disabled, installed: true, usable: await isExecutable(command) })))
      return { providers }
    }
    if (op === 'list') return { providers: await discover() }
    if (choose && (op === 'browse' || op === 'manifest')) {
      const id = op === 'browse' ? field(body.agent) : undefined
      if (id && !isPreset(id)) throw new Error('没有这个助手。')
      const path = await choose(id)
      if (path) {
        await configure('install', id ?? path, id ? { binary: path } : {})
        changed()
      }
      return { providers: await discover() }
    }
    if (['install', 'remove', 'enable', 'disable'].includes(op)) {
      const id = field(body.agent)
      await withStorageQueue('manage-agents', async () => {
        const update = () => configure(op, id)
        if (opened && (op === 'disable' || op === 'remove') && (await installed()).some(p => p.id === id)) {
          await (await opened).reconfigure(id, update)
        } else await update()
      })
      changed()
      return { providers: await discover() }
    }
    const project = await authorizeProject(ctx, field(body.root))
    const id = body.sessionId == null ? undefined : field(body.sessionId)
    if (op === 'inbox') {
      const links=await (await import('./original.ts')).original(project,'originalLinks',{})
      return {links,tasks:opened?(await opened).activity(project):[]}
    }
    if (op.startsWith('original')) {
      const result=await (await import('./original.ts')).original(project, op, body)
      if (op==='originalRemove'||op==='originalLink') notify('assistant-inbox')
      return result
    }
    const migration = await recovery
    if (op === 'attachment') return openAttachment(project, field(id), field(body.attachmentId))
    if (op === 'read') {
      const current = id && await (await service()).read(project, id)
      // Reading one stream should not open and decode every other transcript in the project.
      const rows = id && body.detailOnly === true ? [] : await conversationList(project)
      return { rows, ...current && current, ...((migration?.failed || migration?.unavailable) && { warning: true }) }
    }
    const runtime = await service()
    if (op === 'send') {
      if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 128_000) throw new Error('请输入有效内容。')
      const refs = await submittedReferences(project.root,body.refs)
      const sessionId = await runtime.submit(project, id, {
        text: body.text, refs, draftId: body.draftId ? field(body.draftId) : undefined, agent: field(body.agent), writable: body.writable === true,
      })
      return { sessionId }
    }
    if (op === 'stop') await runtime.cancel(project, field(id))
    else if (op === 'approve') runtime.decide(project, field(id), field(body.question), body.allowed === true)
    else if (op === 'archive') await runtime.archive(project, field(id), body.archived === true)
    else throw new Error('未知的会话操作。')
    return { ok: true }
  }
  return {
    async handle(request: Request) {
      try {
        if (Number(request.headers.get('content-length')) > 1024 * 1024) throw new Error('请求过长。')
        const data = await request.json()
        const result = await operate(data)
        return result instanceof Response ? result : Response.json(result)
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : '助手服务暂不可用。' }, { status: 400 })
      }
    },
    async close() {
      closed = true
      if (timer) clearTimeout(timer)
      if (opened) await (await opened).close()
    },
  }
}
