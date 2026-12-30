/** A view may answer only for the conversation and desk the user actually addressed. */
import type { CaptureEvent, CaptureRegion } from './spatial-activity.ts'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'
import { checkedDirectory, decodeProjectImage, projectName, projectParts, withProjectLock } from 'noven-ledger'
import { checkWorkspaceRequest } from 'noven-ledger/workspace'
import type { WorkspaceReference } from 'noven-ledger/workspace-model'

type Fields = Record<string, unknown>
interface Source {
  readonly root: string
  readonly sessionId?: string
  readonly refs?: readonly WorkspaceReference[]
  readonly canWrite: () => boolean
}
interface Pending {
  source: Source
  selection: WorkspaceReference
  finish(result: Fields): void
}

function selector(value: unknown) {
  if (value === undefined) return
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) throw new Error('Invalid capture target')
  return value
}

function captureRegion(value: unknown): CaptureRegion | undefined {
  if (value === undefined) return
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid capture region')
  const { x, y, width, height } = value as Record<string, unknown>
  if (
    typeof x !== 'number' || typeof y !== 'number' ||
    typeof width !== 'number' || typeof height !== 'number' ||
    !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) ||
    width <= 0 || height <= 0
  ) {
    throw new Error('Invalid capture region')
  }
  return { x, y, width, height }
}

async function writeImage(root: string, output: string, image: NonNullable<ReturnType<typeof decodeProjectImage>>,
  canWrite: () => boolean) {
  const { buf, ext } = image
  const path = relative(root, resolve(root, output)).split(sep).join('/')
  const managed = path.startsWith('.noven/captures/')
  const names = projectParts(managed ? path.slice('.noven/captures/'.length) : path)
  const name = projectName(names.pop())
  if (managed && names.length) throw new Error('Invalid capture directory')
  const parts = managed ? ['.noven', 'captures'] : names
  if (extname(name).toLowerCase().replace('.jpeg', '.jpg') !== '.' + ext) throw new Error('Capture extension does not match the image')
  if (!canWrite()) throw new Error('Capture write no longer allowed')
  const parent = await checkedDirectory(root, parts, parts[0] === '.noven')
  if (!canWrite()) throw new Error('Capture write no longer allowed')
  const file = join(parent, name)
  await writeFile(file, buf, { flag: 'wx', mode: 0o600 })
  return file
}

/**
 * [设计意图] 同项目允许多个会话同时打开。项目刷新共享，现场请求只能由指定视图回答。
 * 外部工具只转送请求。宿主确认贴纸、会话和授权后独占写入；只读会话只收到图片。
 * 视图离开、请求超时、授权撤回均不借用另一个画面。
 * @returns A host-owned request table, cleared as each run exits.
 */
export function createCaptureChannel(host?: object) {
  const pending = new Map<string, Pending>()
  const matches = (id: string, session: unknown, view: unknown) => {
    const current = pending.get(id)
    return !!current && current.source.sessionId === session && current.selection.viewId === view
  }
  return {
    matches,
    revoke(source: Source) {
      for (const item of pending.values()) {
        if (item.source === source) item.finish({ ok: false, error: 'Capture authorization ended' })
      }
    },
    reply(root: string, body: Fields) {
      const id = typeof body.requestId === 'string' ? body.requestId : undefined
      const item = id && pending.get(id)
      if (!id || !item || item.source.root !== root || !matches(id, body.sessionId, body.viewId)) return false
      const ref = item.selection
      if (body.scopeId !== (ref.room ? 'dir:' + ref.room : 'ws:' + root) ||
        body.activeCapId !== (ref.desk ? 'dir-' + ref.desk : 'workspace-board')) {
        item.finish({ ok: false, error: 'The user is no longer looking at the requested desk' })
      } else item.finish(body)
      return true
    },
    async request(source: Source, body: Fields, authorized: () => boolean, send: (event: CaptureEvent) => void): Promise<Fields> {
      const { root, refs, sessionId } = source
      if (!sessionId) throw new Error('Live capture needs a conversation')
      const selection = refs?.findLast(ref => ref.kind === 'selection')
      if (!selection?.viewId || selection.root !== root || selection.unavailable) throw new Error('No submitted view for this project')
      const output = selector(body.outputPath)
      if (output && !source.canWrite()) throw new Error('This conversation cannot save an image')
      const path = selector(body.path)
      const region = captureRegion(body.region)
      const stickerId = selector(body.stickerId) ?? (path ? undefined : selection.stickerId)
      const requestId = 'cap_' + randomUUID()
      const result = await new Promise<Fields>(resolveReply => {
        const finish = (response: Fields) => {
          if (!pending.delete(requestId)) return
          clearTimeout(timer)
          resolveReply(response)
        }
        const timer = setTimeout(() => finish({ ok: false, error: 'No visible canvas for this conversation' }), 9_000)
        pending.set(requestId, { source, selection, finish })
        const target = path ?? (stickerId ? undefined : selection.path)
        send({
          kind: 'capture',
          requestId,
          ...(stickerId && { stickerId }),
          ...(target && { path: target }),
          ...(region && { region }),
        })
      })
      if (result.ok !== true || !authorized()) throw new Error(String(result.error ?? 'Live capture ended'))
      const dataUrl = typeof result.dataUrl === 'string' ? result.dataUrl : ''
      const image = dataUrl && decodeProjectImage(dataUrl)
      if (output && !image) throw new Error('This sticker returned layout details only')
      return withProjectLock(root, async canonical => {
        await checkWorkspaceRequest(canonical, { ...(host && { host }), authorized, refs: refs ?? [] })
        const canWrite = () => authorized() && source.canWrite()
        const imagePath = output && image ? await writeImage(canonical, output, image, canWrite) : null
        if (output && !imagePath) throw new Error('Capture write no longer allowed')
        return {
          ok: true, projectDir: canonical, imagePath, activeCap: result.activeCap, activeCapId: result.activeCapId,
          scopeId: result.scopeId, masthead: result.masthead, stickers: result.stickers,
          ...(image && !imagePath ? { dataUrl } : {}),
          ...(Array.isArray(result.consoleErrors) ? { consoleErrors: result.consoleErrors } : {}),
        }
      })
    },
  }
}
