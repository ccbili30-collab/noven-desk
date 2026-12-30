/** [设计意图] 项目只保存原会话地址。原应用持有历史和权限。发送前重新核对工作区，
 * 不把终端当聊天，不在失败后改开新会话或重发。只由本机受信程序处理原始文本。 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { readProjectText, replaceProjectText, resolveAppHome, withStorageQueue } from 'noven-ledger'
import { linkedAddresses, originalMessageKey, type LinkedChat, type OriginalChoice, type OriginalPage, type OriginalVerdict, type PriorReceipt } from 'noven-protocol'
import { originalOrder } from './original-order.ts'
import { submittedReferences } from './submitted-references.ts'
import type { ProjectKey } from './history/store.ts'
import { commandEnvironment } from './cli/binaries.ts'

const executable = '/Applications/Orca.app/Contents/Resources/bin/orca'
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const clean = (v: unknown) => (typeof v === 'string' ? v : '')
const identity = (v: unknown) => clean(v).replace(/^orca_session_id:/, '')
async function call(...args: string[]) {
  try {
    let refusedOnly = false
    const { stdout } = await promisify(execFile)(executable, ['agent', ...args, '--environment', 'local', '--json'], {
      env: commandEnvironment([]),
      timeout: 14000,
      maxBuffer: 12 * 1024 * 1024,
    }).catch((error) => {
      // A nonzero exit can still carry an explicit refusal or a pending wait.
      if (error.killed) throw error
      if (args[0] === 'wait' && [1, 2].includes(error.code)) return { stdout: String(error.stdout) }
      if (args[0] === 'send' && error.code === 1) {
        refusedOnly = true
        return { stdout: String(error.stdout) }
      }
      throw error
    })
    const reply = JSON.parse(stdout)
    if (reply.ok && reply.result && (!refusedOnly || reply.result.status === 'refused')) return reply.result
  } catch {
    /* Never expose command arguments or private output in errors. */
  }
  throw new Error('无法连接原对话，请检查本机协作应用是否运行。')
}

/** Only an explicit refusal for this receipt can change a later prompt's position.
 * Keep host stages separate from the reader's own verification states. */
function verdict(raw: Record<string, unknown>, id: string, ticket: string): OriginalVerdict {
  if (identity(raw.orcaSessionId) !== id || raw.requestId !== ticket) return { status: 'unproven' }
  const { status, outcome, stage, blockedOn } = raw
  if (status === 'done' && (outcome === 'success' || outcome === 'failure' || outcome === 'cancellation'))
    return { status: outcome }
  if (status === 'refused' || status === 'fenced') return { status }
  if (status === 'timed_out') {
    if (blockedOn === 'permission' || blockedOn === 'question') return { status, stage: blockedOn }
    if (stage === 'queued' || stage === 'submitted' || stage === 'turn_running') return { status, stage }
    return { status }
  }
  return { status: 'unproven' }
}

function row(item: Record<string, unknown>): LinkedChat[] {
  const id = identity(item.orcaSessionId)
  if (item.kind !== 'chat' || !uuid.test(id)) return []
  const work = clean(item.worktreeId)
  const directory = work.includes('::/') ? work.slice(work.indexOf('::/') + 2) : ''
  return [
    {
      id,
      directory,
      workspace: clean(item.workspace),
      title: clean(item.title) || id.slice(0, 8),
      agent: clean(item.agent),
      state: clean(item.state),
    },
  ]
}

export async function original(project: ProjectKey, op: string, body: Record<string, unknown>) {
  const key = createHash('sha256')
    .update(JSON.stringify([project.id, project.directoryId]))
    .digest('hex')
  const dir = join(resolveAppHome(), 'links')
  const path = join(dir, key + '.json')
  const load = async () => {
    const raw = await readProjectText(path)
    return { raw, links: (raw ? JSON.parse(raw) : []) as LinkedChat[] }
  }
  if (op === 'originalLinks') return (await load()).links
  if (op === 'originalList') {
    const related = 'relatedTo' in body
      ? (await load()).links.find(link => link.id === body.relatedTo)
      : undefined
    if ('relatedTo' in body && !related?.directory) throw new Error('该项目未关联此对话。')
    const result = await call('list')
    const rows: OriginalChoice[] = result.agents.flatMap((item: Record<string, unknown>) =>
      row(item).map(chat => ({
        ...chat,
        ...(typeof item.updatedAt === 'number' && Number.isFinite(new Date(item.updatedAt).getTime()) &&
          { updatedAt: item.updatedAt }),
        ...(clean(item.lastAssistantMessage) && { preview: clean(item.lastAssistantMessage).trim().slice(0, 128) }),
      })))
    return {
      rows: rows.filter(r => related
        ? r.id !== related.id && r.directory === related.directory && r.workspace === related.workspace &&
          r.agent === related.agent && r.title === related.title
        : (r.directory === project.root) === (body.other !== true)),
      limited: !!result.truncated,
    }
  }
  const id = identity(body.id)
  if (!uuid.test(id)) throw new Error('请检查协作应用的会话编号。')
  const target = 'orca_session_id:' + id
  async function locate(): Promise<LinkedChat> {
    const data = await call('show', target)
    const match = data.places.flatMap(row).find((r: LinkedChat) => r.id === id)
    if (!match) throw new Error('请在原应用打开这条聊天。终端无法直接续聊。')
    return match
  }
  if (op === 'originalFind') return locate()
  if (op === 'originalLink' || op === 'originalRemove') {
    return withStorageQueue('original:' + key, async () => {
      const { raw, links } = await load()
      const next = links.filter((r) => r.id !== id)
      if (op === 'originalLink') {
        const found = await locate()
        if (body.directory !== found.directory || body.workspace !== found.workspace || body.agent !== found.agent)
          throw new Error('工作区或助手已变化，请重新选择。')
        next.unshift(found)
      }
      await mkdir(dir, { recursive: true, mode: 0o700 })
      await replaceProjectText(path, raw, JSON.stringify(next))
      return next
    })
  }
  const linked = (await load()).links.find((r) => r.id === id)
  if (!linked) throw new Error('该项目未关联此对话。')
  if ((op === 'originalSend' || 'directory' in body || 'workspace' in body || 'agent' in body) &&
      (body.directory !== linked.directory || body.workspace !== linked.workspace || body.agent !== linked.agent))
    throw new Error('原工作区或助手已变化，请重新关联。')
  async function check(expected: LinkedChat, preview = false) {
    const found = await locate()
    if (
      found.directory !== expected.directory ||
      found.workspace !== expected.workspace ||
      (found.agent !== expected.agent && !(preview && found.directory && found.agent))
    )
      throw new Error('原工作区或助手已变化，请重新关联。')
    return found
  }
  const order = originalOrder(linked, key)
  const wait = async (ticket: string) => verdict(await call('wait', ticket, '--timeout', '1'), id, ticket)
  const history = async () => {
    const current = await check(linked, op === 'originalRead')
    const result = await call('read', target, '--limit', '100')
    if (
      result.kind !== 'chat' ||
      identity(result.orcaSessionId) !== id ||
      ('agent' in result && result.agent !== current.agent) ||
      ('workspace' in result && result.workspace !== linked.workspace) ||
      ('worktreeId' in result && row(result)[0]?.directory !== linked.directory)
    )
      throw new Error('原对话不匹配。')
    const page: OriginalPage = {
      ...(current.agent !== linked.agent && { reconnect: current }),
      limited: !!result.limited,
      state: clean(result.state),
      entries: result.entries.flatMap((e: Record<string, unknown>) => [
        {
          kind: clean(e.kind),
          role: clean(e.role),
          state: clean(e.state),
          pending: e.pending === true,
          text: clean(e.text) || (e.kind === 'tool' ? clean(e.name) : ''),
          ...(e.shortened === true && { shortened: true }),
        },
        ...(Array.isArray(e.tools)
          ? e.tools.map((tool) => ({
              kind: 'tool',
              role: '',
              state: clean(tool?.state),
              pending: false,
              text: clean(tool?.name),
            }))
          : []),
      ]),
    }
    await Promise.all(page.entries.map(async row => {
      if (row.kind === 'message' && !row.shortened && row.text.trim())
        row.key = await originalMessageKey(row.role, row.text)
    }))
    return page
  }
  if (op === 'originalRead') {
    const tickets = (raw: unknown): string[] => Array.isArray(raw) ? raw.filter(v => uuid.test(clean(v))) : []
    const legacy: PriorReceipt[] = Array.isArray(body.legacy) ? body.legacy.filter(item =>
      uuid.test(clean(item?.ticket)) && /^[a-f0-9]{64}$/.test(clean(item.key)) &&
      Number.isSafeInteger(item.occurrence) && item.occurrence > 0) : []
    const page = await history()
    // Reading another assistant's transcript must never consume the old one's receipts.
    if (page.reconnect) return page
    return order.read(page, tickets(body.checking), tickets(body.watching), legacy, tickets(body.unbound), wait)
  }
  if (op === 'originalWait' && uuid.test(clean(body.ticket))) {
    const ticket = clean(body.ticket)
    return order.receipt(ticket, wait)
  }
  if (op !== 'originalSend') throw new Error('无效操作。')
  const text = clean(body.text)
  if (!text.trim() || text.length > 16000 || text.includes('\0')) throw new Error('请发送一到一万六千字。')
  return withStorageQueue('original:' + key, async () => {
    const current = (await load()).links.find((r) => r.id === id)
    if (
      !current ||
      current.agent !== linked.agent ||
      current.directory !== linked.directory ||
      current.workspace !== linked.workspace
    )
      throw new Error('会话关联已变化。')
    const refs=await submittedReferences(project.root,body.refs)
    const suffix=linkedAddresses(project.root,refs)
    if(suffix===undefined)throw new Error('引用已失效。')
    if(text.length+suffix.length>16000)throw new Error('加上引用后，消息超出一万六千字。')
    const verify = async () => {
      if (refs.length) {
        const actual = await submittedReferences(project.root, body.refs)
        if (linkedAddresses(project.root, actual) !== suffix) throw new Error('引用已失效。')
      }
      await check(linked)
    }
    return order.send(text + suffix, history, verify, async () => {
      const response = await call('send', target, '--text=' + text + suffix, ...(body.steer === true ? ['--now'] : []))
        .catch(() => { throw new Error('原应用未确认送达，请核对原对话，避免重复发送。') })
      if (response.status === 'refused') return { refused: true }
      const ticket = clean(response.receipt?.requestId)
      if (response.status !== 'accepted' || identity(response.receipt?.orcaSessionId) !== id || !uuid.test(ticket))
        throw new Error('未确认送达，请先检查原会话，避免重复发送。')
      return { ticket, queued: response.receipt.delivery === 'admitted_queued' }
    })
  })
}
