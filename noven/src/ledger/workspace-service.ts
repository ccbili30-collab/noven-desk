/**
 * Host-local workspace folder operations (themes, folders, moves); callers must
 * authorize the project before dispatch. Registered by the package that owns the
 * real-directory rules so every consumer — canvas, tree, AI tools — runs the SAME
 * operation instead of re-implementing it.
 */
import { requireAgentWrite } from './agent-policy.ts'
import type { WorkspaceAuthContext } from './host-projects.ts'
import { isAuthorizedProjectRoot, requireSessionProject } from './workspace-auth.ts'
import type { SubmittedWorkspace, WorkspaceRequest } from './workspace-request.ts'

/** File, folder and layout operations available to the assistant for an active project. */
export interface NovenWorkspaceService {
  /** A single conversation's latest actual instruction in its current turn. */
  submitted?(session: string): SubmittedWorkspace | undefined
  /** Record one turn's observed external actions, even if the answer stream stopped early. */
  report?(session: string, summary: string): void

  /**
   * Run one folder operation against a project root.
   * @throws When the operation is refused (invalid path, protected entry, conflict).
   */
  folderOp(root: string, op: Record<string, unknown>, request?: WorkspaceRequest): Promise<Record<string, unknown>>

}

/**
 * Simulator operations are registered separately from folder operations because
 * they live in a different plugin; both are reached through the same authorized
 * bridge so agents never need a browser login or a hard-coded port.
 */
export interface NovenSimulatorService {
  simulator(projectDir: string, action: string, body: Record<string, unknown>, authorized?: () => boolean): Promise<Record<string, unknown>>
}

const services = new WeakMap<object, NovenWorkspaceService>()
const simulators = new WeakMap<object, NovenSimulatorService>()

/**
 * Register the simulator operations for one host's lifetime.
 * @param hostKey Host object that owns this registration.
 * @param service Implementation for this host.
 * @returns A disposer for this host's simulator registration.
 */
export function registerSimulatorService(hostKey: object, service: NovenSimulatorService): () => void {
  if (simulators.has(hostKey)) throw new Error('Simulator service is already registered for this host')
  simulators.set(hostKey, service)
  return () => { if (simulators.get(hostKey) === service) simulators.delete(hostKey) }
}

/**
 * Look up the conversation simulator for one host.
 * @param hostKey Host object that owns this registration.
 * @returns The simulator service for this host, if the simulator plugin is loaded.
 */
export function getSimulatorService(hostKey: object): NovenSimulatorService | undefined {
  return simulators.get(hostKey)
}

/**
 * Register for one host's lifetime.
 * @param hostKey Host object that owns this registration.
 * @param service Implementation for this host.
 * @returns A disposer for this host's workspace registration.
 */
export function registerWorkspaceService(hostKey: object, service: NovenWorkspaceService): () => void {
  if (services.has(hostKey)) throw new Error('Workspace service is already registered for this host')
  services.set(hostKey, service)
  return () => { if (services.get(hostKey) === service) services.delete(hostKey) }
}

/**
 * Resolve the project operations attached to the current host.
 * @param hostKey Host object that owns this registration.
 * @returns The active service for this host, if loaded.
 */
export function getWorkspaceService(hostKey: object): NovenWorkspaceService | undefined {
  return services.get(hostKey)
}

/**
 * Capture the same submitted references for all tools and check the live grant after waiting.
 * @param ctx Host access to the active session and workspace services.
 * @param root Authorized project of the operation.
 * @param exec Tool owner and cancellation signal.
 * @param readOnly Whether this operation can complete without a write grant.
 * @returns The turn's selection, never a later window selection.
 */
export function workspaceToolRequest(
  ctx: WorkspaceAuthContext & { readonly root: object }, root: string,
  exec: Parameters<typeof requireAgentWrite>[0], readOnly = false,
): WorkspaceRequest {
  const session = exec.agent?.session
  if (!session?.id) throw new Error('当前会话未绑定项目目录')
  const id = session.id
  const local = root === session.header.cwd
  const granted = readOnly ? () => !exec.signal?.aborted : requireAgentWrite(exec, root)
  return {
    host: ctx.root,
    authorized: async () => {
      const current = await requireSessionProject(ctx, { id, header: session.header })
      return (current === root || (!local && await isAuthorizedProjectRoot(ctx, root) === root)) && granted()
    },
    ...(local && { refs: getWorkspaceService(ctx.root)?.submitted?.(id)?.refs ?? [] }),
  }
}

/** The same named operations as the project tree, excluding irreversible trash emptying. */
const actions = new Set([
  'create_theme', 'promote_theme', 'rename_theme', 'demote_theme', 'create_spoke',
  'set_spoke', 'reorder_spoke', 'create_dir', 'create_document', 'rename', 'duplicate',
  'move_into_folder', 'present', 'promote_to_folder', 'demote_folder',
])

/**
 * Dispatch a supported workspace operation with the original request context.
 * @param host Application providing the workspace implementation.
 * @param root Authorized project.
 * @param input Project-relative paths. An explicit document path includes its extension.
 * @param request Revalidated on the project queue for live grants.
 * @returns Only committed results, including the real path chosen for an independent copy.
 */
export async function workspaceAction(host: object, root: string, input: Record<string, unknown>, request: WorkspaceRequest = {}): Promise<Record<string, unknown>> {
  const service = getWorkspaceService(host)
  if (!service || typeof input.op !== 'string' || !actions.has(input.op)) throw new Error('Unsupported workspace action')
  const body = input.op === 'reorder_spoke' ? { before: null, ...input } : input
  const result = await service.folderOp(root, body, { ...request, host })
  return { status: 'saved', op_type: input.op, project_root: root, ...result }
}
