import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { intelligenceFor } from 'noven-protocol'
import { projectRootPath } from './registry.ts'
import { insideDirectory, invalidEntry, projectEntry, projectParts } from './project-files.ts'
import { readOriginalFile, workIdentity } from './document-identity.ts'
import { workspaceParent } from './workspace-parent.ts'
import { currentProjectId, projectPointers, projectUnmounted, type WorkspaceAuthContext } from './host-projects.ts'

async function existingDirectory(path: string): Promise<string | undefined> {
  if (!isAbsolute(path)) return undefined
  try {
    const canonical = await realpath(path)
    return (await stat(canonical)).isDirectory() ? canonical : undefined
  } catch { return undefined }
}

/**
 * Resolve a candidate against the host's project access.
 * @param ctx Host providing workspace access and registration data.
 * @param candidate Proposed project root.
 * @returns An authorized directory or undefined.
 */
export async function isAuthorizedProjectRoot(ctx: WorkspaceAuthContext, candidate: string): Promise<string | undefined> {
  const root = await existingDirectory(candidate)
  if (!root) return
  const row = (await projectPointers(ctx)).find(item => item.root === root)
  return row && await currentProjectId(row) ? root : undefined
}

const privateEntry = /(?:^|[/\\])\.noven(?:\.json)?(?:[/\\]|$)/iu

/**
 * [设计意图] 当前会话和已挂载的其他项目都可能存放在诺文自己的资料目录下。
 * 只从项目边界向内认内部记录。显示路径和本地实际路径都要检查，不能凭别名绕过。
 * 这里只保护记录，不授予写权限。源码、隐藏文件和依赖能否修改仍由执行者权限决定。
 * @param ctx Host owning the mounted project list.
 * @param cwd Working project supplied by the active session.
 * @param display Path as seen by the tool.
 * @param local Canonical target only for a local filesystem provider.
 * @returns Whether the write must go through a Noven operation.
 */
export async function targetsProjectRecord(ctx: WorkspaceAuthContext, cwd: string | undefined, display: string, local?: string): Promise<boolean> {
  let mounted: Awaited<ReturnType<typeof projectPointers>> | undefined
  const projects = async (path: string) => {
    if (cwd && isAbsolute(cwd)) {
      if (insideDirectory(cwd, path)) return [cwd]
      const canonical = await existingDirectory(cwd)
      if (canonical && insideDirectory(canonical, path)) return [canonical]
    }
    mounted ??= await projectPointers(ctx)
    const roots: string[] = []
    for (const row of mounted) {
      if (insideDirectory(row.root, path) && await currentProjectId(row)) roots.push(row.root)
    }
    return roots
  }
  for (const path of new Set([display, local])) {
    if (!path || !privateEntry.test(path)) continue
    if (!isAbsolute(path)) return true
    const roots = await projects(path)
    if (!roots.length || roots.some(root => privateEntry.test(relative(root, path)))) return true
  }

  return false
}

interface SessionLocation {
  readonly header?: { readonly cwd?: string }
}

interface ProjectHost extends WorkspaceAuthContext {
  readonly root?: object
}

/**
 * [设计意图] 会话保存的是上次所在的位置。移除项目或换成同名目录之后，
 * 树、文稿、预览和助手都要重新核对挂载。没有项目管理服务的独立宿主仍由会话给出范围。
 * @param ctx Host that owns the current mount list.
 * @param session Actual session and its current header.
 * @returns The mounted original, or undefined for a stale session.
 */
async function currentSessionProject(ctx: WorkspaceAuthContext, session: string, root: string) {
  if (projectUnmounted(ctx, root, session)) return
  if (ctx.get?.('workspaceRegistry') && await isAuthorizedProjectRoot(ctx, root) !== root) return
  return root
}

/**
 * @param ctx Host that issued the tool call.
 * @param session Live session supplied by the host, never by tool arguments.
 * @returns The current project of this session. Refuse a detached or replaced project.
 */
export async function requireSessionProject(ctx: WorkspaceAuthContext, session?: SessionLocation & { readonly id: string }): Promise<string> {
  const root = session?.header?.cwd
  if (!session || !root || !isAbsolute(root)) throw invalidEntry('当前会话未绑定项目目录')
  if (!await currentSessionProject(ctx, session.id, root)) throw invalidEntry('当前项目已移除或更换，请重新打开原项目。')
  return root
}

const NO_CACHE = { 'Cache-Control': 'private, no-store' }

/**
 * [设计意图] 一个动作可以带会话和项目两个线索，它们必须指向同一个项目。
 * 会话从当前宿主或持久化记录读取，未知会话不能退到另一个项目。
 * 没有会话时只接受已登记的目录。跨项目移动的目的地也用同样的检查。
 * @param request Incoming query, or an explicit destination from the same request.
 * @param ctx Host supplying the current conversation-to-project binding.
 * @returns One project address, or the refusal shared by all work surfaces.
 */
export async function requestProject(request: Request | { session: string | null; root: string | null }, ctx: ProjectHost): Promise<{ root: string } | Response> {
  if (request instanceof Request) {
    const query = new URL(request.url).searchParams
    request = { session: query.get('session'), root: query.get('root') }
  }
  const { session, root: expected } = request
  if (session !== null) {
    const owner = intelligenceFor(ctx.root ?? ctx)
    const root = await owner?.projectOf(session)
    if (owner !== intelligenceFor(ctx.root ?? ctx)) return new Response('session changed', { status: 409, headers: NO_CACHE })
    if (!root || !isAbsolute(root)) return new Response('unknown session', { status: 404, headers: NO_CACHE })
    if (!await currentSessionProject(ctx, session, root)
      || (expected !== null && (!isAbsolute(expected) || await projectRootPath(expected) !== await projectRootPath(root)))) {
      return Response.json({ error: 'conflict', scope: 'project' }, { status: 409, headers: NO_CACHE })
    }
    return { root }
  }
  const root = await isAuthorizedProjectRoot(ctx, expected ?? '')
  return root ? { root } : new Response('unregistered workspace', { status: 403, headers: NO_CACHE })
}

/**
 * Resolve an existing path inside a workspace, optionally including the root.
 * @param root Authorized directory of the selected project.
 * @param target File or directory whose resolved location must be authorized.
 * @param allowRoot Permit the directory itself as a valid target.
 * @returns The resolved target when it belongs to the selected directory.
 */
export async function assertInsideDirReal(root: string, target: string, allowRoot = false): Promise<string | undefined> {
  const pair = await Promise.all([realpath(root), realpath(target)]).catch(() => undefined)
  if (!pair) return undefined
  const [base, canonical] = pair
  return insideDirectory(base, canonical, allowRoot) ? canonical : undefined
}

/**
 * Read an import source for the selected project. Relative paths start at the project root.
 * @param root Authorized project directory.
 * @param path User selection, absolute or relative to the project.
 * @param maximum Optional byte limit for the requested use.
 * @returns The bytes of that very file, under the same rules as the project tree.
 */
export async function readProjectFile(root: string, path: string, maximum?: number): Promise<Buffer<ArrayBuffer>> {
  const base = await realpath(root)
  const rel = relative(root, resolve(root, path))
  const file = resolve(base, rel.startsWith('..' + sep) ? path : rel)
  const local = relative(base, file)
  if (!insideDirectory(base, file)) {
    throw new Error('请在当前项目中选择一个已有文件。')
  }
  const parts = projectParts(local.split(sep).join('/'))
  await workspaceParent(base, parts)
  const item = await projectEntry(base, file)
  if (!item?.info.isFile() || item.info.nlink !== 1n || (maximum !== undefined && item.info.size > maximum)) {
    throw new Error('请选择项目内符合大小要求的普通文件。')
  }
  const bytes = await readOriginalFile(base, file, (await workIdentity(item.physical)).id)
  if (!bytes || (maximum !== undefined && bytes.length > maximum)) throw new Error('文件已变化，请重新选择。')
  return bytes
}
