/**
 * [设计意图] 会话所在的工作区拥有挂载状态和显示名。项目登记保留可携带的编号及离线提示。
 * 展示时以挂载项为准，激活、改名和移出都经过已有工作区服务。读清单不修写项目。
 * 独立的文件工具没有工作区服务时仍能按登记表找回原件。
 */
import { homedir } from 'node:os'
import { resolveMiscProjectRoot } from './app-paths.ts'
import { basename } from 'node:path'
import { insideDirectory, invalidEntry, occupiedEntry, projectDirectoryId } from './project-files.ts'
import { resolveAppHome, isMiscProjectRoot, loadRegistry, normalizeRoot, projectRootPath, readMarker, registryRow, renameProject } from './registry.ts'

/** Minimal service access needed to read the current set of project mounts. */
export interface WorkspaceAuthContext {
  get?(name: string): unknown
}

interface Mount {
  readonly id: string
  readonly directoryId?: string | undefined
  readonly path: string
  readonly title: string
  readonly createdAt: string
  readonly updatedAt: string
}

interface Mounts {
  list(): readonly Mount[]
  create(path: string, title?: string): Promise<Mount>
  delete(id: string): Promise<boolean>
  isUnmounted?(path: string, session?: string): boolean
}

interface WorkspaceCommands {
  rename(request: { workspaceId: string; title: string }): Promise<{ workspace: { path: string; title: string } }>
}

function mounts(ctx: object) {
  return (ctx as WorkspaceAuthContext).get?.('workspaceRegistry') as Mounts | undefined
}

/**
 * Read the current mounts from the same service that admits conversations.
 * @param ctx Host owning the workspace registry.
 * @returns Active workspaces, empty for an offline registry.
 */
export function mountedProjects(ctx: object): readonly Mount[] {
  return mounts(ctx)?.list() ?? []
}

/** Active project as selected by the workspace service, or a standalone registered directory. */
export interface ProjectPointer {
  readonly root: string
  readonly id?: string
  readonly title?: string
  readonly addedAt?: string
  readonly updatedAt?: string
  readonly directoryId?: string
}

/**
 * [设计意图] 工作区服务独占挂载清单。单独使用文件工具时才用离线登记。
 * 项目页、资料页、授权和管家按同一清单找项目，旧会话不产生权限。
 * 清单只需轻量身份，不遍历作品，也不根据项目里的文件自动挂载。
 * @param ctx Current host if available.
 * @returns The project identities and display names available to this host.
 */
export async function projectPointers(ctx: object = {}): Promise<readonly ProjectPointer[]> {
  const records = await loadRegistry()
  const service = mounts(ctx)
  if (!service) return records
  const byRoot = new Map(records.map(item => [normalizeRoot(item.root), item]))
  return service.list().map(ws => {
    const saved = byRoot.get(normalizeRoot(ws.path))
    const directoryId = ws.directoryId ?? saved?.directoryId
    return {
      root: ws.path, title: ws.title, id: saved?.id ?? ws.id, ...(directoryId && { directoryId }),
      addedAt: saved?.addedAt ?? ws.createdAt, updatedAt: ws.updatedAt,
    }
  })
}

/**
 * Prevent a past conversation from silently reacquiring an explicitly removed folder.
 * @param ctx Current workspace host.
 * @param path Recorded canonical path.
 * @param session Optional originating conversation.
 * @returns Whether the user must reattach the original first.
 */
export function projectUnmounted(ctx: object, path: string, session?: string): boolean {
  return mounts(ctx)?.isUnmounted?.(path, session) ?? false
}

/**
 * A whole-project discard must not take another workspace or the user's application data along.
 * @param ctx Current project host.
 * @param root Canonical directory selected by the user.
 * @param includeSelf Ordinary folder commands cannot move or delete a mounted root itself.
 * @returns Whether the folder contains another protected location.
 */
export async function containsOtherProjects(ctx: object, root: string, includeSelf = false): Promise<boolean> {
  const protectedRoots = await Promise.all([resolveAppHome(), homedir(), resolveMiscProjectRoot()].map(projectRootPath))
  const projects = await projectPointers(ctx)
  return protectedRoots.some(path => insideDirectory(root, path, true))
    || projects.some(item => insideDirectory(root, item.root, includeSelf))
}

/**
 * 同一份项目清单也保护从外层目录看见的项目。普通文稿和布置仍可正常操作。
 * @param path Folder being moved, unwrapped or discarded.
 * @param host Workspace service when running in the application.
 */
export async function assertMovableDirectory(path: string, host: object = {}): Promise<void> {
  if (await containsOtherProjects(host, await projectRootPath(path), true)) throw invalidEntry('containsProjects')
}

interface ProjectDetails {
  readonly root: string
  readonly directoryId?: string
  readonly title: string
  readonly missing: boolean
  readonly misc: boolean
  readonly id: string | undefined
  readonly description: string | undefined
  readonly addedAt: string | undefined
  readonly updatedAt: string | undefined
}

/**
 * [设计意图] 项目列表、房间操作和对话都认挂载时的真实目录。
 * 同名目录或上层目录被换成另一个地址时，在原地址恢复之前不把它显示为可用。
 * @param entry Canonical address and any pinned directory identity.
 * @returns The original directory id, or null when no longer at its own address.
 */
export async function currentProjectId(entry: ProjectPointer): Promise<string | null> {
  const { root, directoryId } = entry
  if (await projectRootPath(root).catch(() => null) !== root) return null
  const actual = await projectDirectoryId(root).catch(() => null)
  return directoryId && directoryId !== actual ? null : actual
}

/**
 * Resolve one display entry. The portable marker supplies hints, never a second mount.
 * @param entry One address from the host list or the current session.
 * @returns A display row with an identity for confirmed folder operations when still available.
 */
export async function projectDetails(entry: ProjectPointer): Promise<ProjectDetails> {
  const { root } = entry
  const directoryId = await currentProjectId(entry)
  const marker = directoryId ? await readMarker(root) : undefined
  return {
    root, ...(directoryId && { directoryId }), missing: !directoryId, misc: isMiscProjectRoot(root),
    title: entry.title ?? marker?.title ?? basename(root),
    id: entry.id ?? marker?.id, description: marker?.description,
    addedAt: entry.addedAt ?? marker?.createdAt, updatedAt: entry.updatedAt,
  }
}

/**
 * Read one selected workspace from the same list used by the tree and the assistant.
 * @param ctx Current workspace host, if one exists.
 * @param root Canonical session or workspace directory.
 * @returns The matching visible name and details, falling back to an unmounted session's own directory.
 */
export async function projectAt(ctx: object | undefined, root: string): Promise<ProjectDetails> {
  const normalized = normalizeRoot(root)
  return projectDetails((await projectPointers(ctx)).find(row => row.root === root || normalizeRoot(row.root) === normalized) ?? { root })
}

/**
 * Mount a registered project, using its saved title only on first attachment.
 * @param ctx Host owning the workspace registry.
 * @param root Registered project directory.
 * @param title Initial or portable display title.
 */
export async function mountProject(ctx: WorkspaceAuthContext, root: string, title?: string): Promise<void> {
  const service = mounts(ctx)
  if (service && !service.list().some(ws => ws.path === root)) await service.create(root, title)
}

/**
 * Remove the sidebar entry. Session archives and their retention timers are independent.
 * @param ctx Host owning the workspace registry.
 * @param root Exact directory that was removed.
 */
export async function unmountProject(ctx: WorkspaceAuthContext, root: string): Promise<void> {
  const service = mounts(ctx)
  if (!service) return
  const normalized = normalizeRoot(root)
  const workspace = service.list().find(ws => ws.path === root || normalizeRoot(ws.path) === normalized)
  if (workspace) await service.delete(workspace.id)
}

/**
 * Submit both user and assistant title changes to the workspace command that checks name ownership.
 * @param ctx Owner of the mounted workspace, when present.
 * @param root Authorized directory selected at the time of the request.
 * @param title New display title, never a filesystem rename.
 * @param authorize Optional permission check repeated just before dispatch.
 */
export async function changeProjectTitle(ctx: WorkspaceAuthContext, root: string, title: string, authorize?: () => void): Promise<void> {
  const canonical = await projectRootPath(root)
  const next = title.trim()
  if (!next || canonical !== root || isMiscProjectRoot(root)) throw invalidEntry('Invalid project title or location')
  const mounted = mountedProjects(ctx).find(item => item.path === root)
  if (mounted) {
    const controller = ctx.get?.('workspaceController') as WorkspaceCommands | undefined
    if (!controller) throw invalidEntry('Workspace service unavailable')
    authorize?.()
    try {
      const { workspace } = await controller.rename({ workspaceId: mounted.id, title: next })
      if (workspace.path !== root || workspace.title !== next) throw occupiedEntry()
    } catch (error) {
      if ((error as { code?: string }).code === 'workspace/name-conflict') throw occupiedEntry()
      throw error
    }
    return
  }
  if (mounts(ctx) || !await registryRow(root)) throw invalidEntry('Project is not registered')
  authorize?.()
  await renameProject(root, next)
}
