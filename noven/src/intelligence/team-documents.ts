/**
 * [设计意图] 主助手和子助手共用同一文稿操作。子助手只提交任务范围的作品，不能选择项目、伪造原文或借用主助手的其他工具。
 * 原文保留在本次派发内。等用户确认时不占用项目队列，轮到保存还要复核授权与原件。
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { WorkHost } from 'noven-host'
import { toolSchema } from './tool-schema.ts'
import {
  projectName, projectParts, readDocumentText, saveDocumentText, withProjectLock,
  withStorageQueue, workspaceParent,
} from 'noven-ledger'
import { checkWorkspaceRequest, notifySpatialReload } from 'noven-ledger/workspace'
import type { ScopedToolEndpoint, WorkItem, WorkspaceReference } from 'noven-protocol'
import type { TaskFiles } from './team-scheduler.ts'

const submissions = {
  action: { type: 'string', enum: ['read', 'create', 'save'], required: true, description: 'read 读取原文，create 新建，save 保存之前读到的文件。' },
  path: { type: 'string', required: true, description: '项目内已有目录下的文件相对路径，不含项目名。' },
  content: { type: 'string', description: '新建或保存时须提交完整正文。' },
} as const
const inspection = {
  action: { type: 'string', enum: ['read'], required: true, description: 'read 读取原文。' },
  path: submissions.path,
} as const
const submissionDescription = '读写本项目的文本文件。新建用 create。修改须先用本工具 read，再用 save 提交完整新稿。仅 saved 为真表示实际保存。遇到拒绝或冲突立即停止并报告。'

interface Options {
  ctx: WorkHost
  sessionId: string
  canWrite(): boolean
  ask(reason: string, signal: AbortSignal): Promise<boolean>
  cwd: string
  refs: readonly WorkspaceReference[]
  task?: WorkItem
  files?: TaskFiles
  saved?(path: string): void
  signal: AbortSignal
  verify(): Promise<void>
}

type Original = Awaited<ReturnType<typeof readDocumentText>>
class Refusal extends Error {}
class ReadFirst extends Refusal {}

function revision(fileId: string | undefined, content: string): string {
  return createHash('sha256').update(fileId ?? '').update('\0').update(content).digest('hex')
}

/**
 * Revalidate an earlier save before resuming a partially completed task.
 * @param cwd Original project.
 * @param path Earlier project-relative output.
 * @param expected Private digest of the identity and exact text.
 * @returns False on any change, missing file or stale identity.
 */
export async function sameDocument(cwd: string, path: string, expected: string): Promise<boolean> {
  return withProjectLock(cwd, async dir => {
    if (dir !== cwd) return false
    const parts = projectParts(path)
    const target = join(await workspaceParent(dir, parts, { visible: true }), projectName(parts.at(-1)))
    const { content, fileId } = await readDocumentText(dir, target)
    return !!fileId && content !== null && revision(fileId, content) === expected
  }).catch(() => false)
}

function explanation(error: unknown): string {
  if (error instanceof Refusal) return error.message
  switch ((error as NodeJS.ErrnoException)?.code) {
    case 'EEXIST': return '保存冲突，原文件已经变化或同名文件已存在，未覆盖。'
    case 'ENOENT': return '找不到原文件或所在目录。'
    case 'ERR_ENCODING_INVALID_ENCODED_DATA': return '无法完整读取文本。'
    default: return '文件不可用、项目已变化或操作未获授权。'
  }
}

/**
 * Bind document access to one assignment until its worker exits.
 * @param options One host-authenticated dispatch, never a model-supplied session.
 * @returns The very same submission operation for a native tool and a process grant.
 */
export function taskDocuments(options: Options) {
  const { ctx, sessionId, cwd, refs, task, files, signal, verify } = options
  const readOnly = task?.access === 'read-only' || !options.canWrite()
  const description = readOnly ? '只读核对本项目的普通文本文件。' : submissionDescription
  const parameters = readOnly ? inspection : submissions
  const originals = new Map<string, Original>()
  const closed = new AbortController()
  const queue = 'noven-document:' + (task?.dispatchId ?? sessionId)
  let failure: string | undefined
  let targetForReceipt: string | undefined

  function current(lifetime: AbortSignal, writing: boolean) {
    lifetime.throwIfAborted()
    if (writing && (readOnly || !options.canWrite())) {
      throw new Refusal('当前任务只读或主会话授权已结束。')
    }
  }

  async function submit(input: Record<string, unknown>, lifetime: AbortSignal): Promise<Record<string, unknown>> {
    const { action, path, content } = input
    if (readOnly && action !== 'read') throw new Refusal('当前任务只读，未写入。')
    if (typeof path !== 'string' || Object.keys(input).some(key => !Object.hasOwn(parameters, key))
      || (action !== 'read' && action !== 'create' && action !== 'save')) throw new Refusal('请指定操作和项目相对路径。')
    if (failure) throw new Refusal(failure)
    const parts = projectParts(path)
    const leaf = projectName(parts.at(-1))
    const writing = action !== 'read'
    if (writing) targetForReceipt = path
    const base = originals.get(path)
    const check = () => {
      current(lifetime, writing)
      if (writing) {
        try { files?.check(path) } catch { throw new Refusal('文件不在任务范围内或已由其他子助手保存。') }
      }
      return true
    }
    // A selected original can follow a rename, but a grant for a specific path cannot.
    // Neither re-create the old path nor silently transfer permission to the new one.
    const resolveTarget = async (dir: string, authorized: () => boolean) => {
      if (dir !== cwd) throw new Refusal('原项目已经更换。')
      await verify()
      const resolved = await checkWorkspaceRequest(dir, { host: ctx.root, refs, authorized })
      for (const [index, original] of refs.entries()) {
        for (const key of ['path', 'room', 'desk'] as const) {
          const prior = original[key]
          if (!prior || prior === resolved.refs[index]?.[key]) continue
          const old = prior.normalize().toLowerCase()
          const requested = path.normalize().toLowerCase()
          if (requested === old || requested.startsWith(old + '/')) {
            throw new Refusal('已选原件或目录已改名或移动，请按新位置重新派发。')
          }
        }
      }
      return join(await workspaceParent(dir, parts, { visible: true }), leaf)
    }
    check()
    let approved = false
    if (writing) {
      if (typeof content !== 'string' || content.includes('\0')) throw new Refusal('需要完整的文本内容。')
      if (action === 'save' && !base?.fileId) throw new ReadFirst('修改已有文件前请用 noven_document 的 read 读取原文。')
      if (action === 'create' && base?.fileId) throw new Refusal('文件已经存在，未覆盖。')
      approved = await withStorageQueue('noven-team-approval:' + sessionId, async () => {
        await withProjectLock(cwd, dir => resolveTarget(dir, check))
        check()
        const reason = (task ? '子助手「' + task.id + '」' : '') + (action === 'create' ? '新建' : '修改') + '「' + path + '」'
        return options.ask(reason, lifetime)
      })
      if (!approved) throw new Refusal('本次保存未获批准。')
    }
    return withProjectLock(cwd, async dir => {
      const authorize = () => {
        check()
        if (writing && !approved) throw new Refusal('保存权限已经变化，请重新确认。')
        return true
      }
      const target = await resolveTarget(dir, authorize)
      if (action === 'read') {
        const original = await readDocumentText(dir, target)
        if (original.content?.includes('\0')) throw new Refusal('只能读取普通文本。')
        if (base && (original.fileId !== base.fileId || original.content !== base.content)) throw new Refusal('原文已变化，请保留现有内容。')
        check()
        originals.set(path, original)
        return { path, exists: original.content !== null, content: original.content }
      }
      const text = content as string
      const fileId = await saveDocumentText(dir, target, base?.content ?? null, text, base?.fileId, ctx.root, authorize)
      originals.set(path, { content: text, fileId })
      options.saved?.(path)
      await files?.saved(path, revision(fileId, text))
      notifySpatialReload(ctx.root, dir)
      return { path, saved: true, bytes: Buffer.byteLength(text) }
    })
  }

  const execute = (input: Record<string, unknown>, call: AbortSignal) => withStorageQueue(queue, async () => {
    const lifetime = AbortSignal.any([call, signal, closed.signal])
    targetForReceipt = undefined
    try {
      return await submit(input, lifetime)
    } catch (error) {
      const message = explanation(error)
      if (input.action !== 'read' && !(error instanceof ReadFirst)) {
        failure ??= targetForReceipt ? '「' + targetForReceipt + '」' + message : message
      }
      throw new Error(message)
    }
  })
  const endpoint: ScopedToolEndpoint = {
    definition: { name: 'noven_document', description, inputSchema: toolSchema(parameters) }, execute,
  }
  return {
    endpoint,
    get failure() { return failure },
    async close() {
      closed.abort()
      await withStorageQueue(queue, async () => {})
    },
  }
}
