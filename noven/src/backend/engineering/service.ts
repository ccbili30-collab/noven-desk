import { projectDirectoryId, requestFields, requestProject, insideDirectory } from 'noven-ledger'
import { withProjectRegistration } from '../workspace/project-queue.ts'
import { previewTasks } from './preview-task.ts'
import { point } from './preview-source.ts'
import { editActions } from './assistant-files.ts'
import { assistantAction } from './assistant.ts'
import type { EngineeringActivity, EngineeringHandler } from 'noven-protocol'
import type { WorkHost } from 'noven-host'
import { catalog, add, remove, target } from './git.ts'
import { EngineeringError } from './native.ts'
import { patchFor, transferRequest } from './adoption.ts'
import { changes, restore } from './changes.ts'
import { checkResults } from './verification.ts'
import { commands, reviewed } from './recipes.ts'
import { Terminals, type LaunchGuard } from './terminals.ts'

export function engineering(host: WorkHost, activity: () => void, ended?: (id:string,unknown:boolean)=>void) {
  const projects = new Map<string, Terminals>()
  let closed = false
  const revisions = new Map<string, number>()
  function invalidate(root: string) {
    revisions.set(root, (revisions.get(root) ?? 0) + 1)
    activity()
  }

  // The desk falls back to another project when the source disappears. Preserve only
  // the affected tasks' stop handles across that switch; never send another project's output.
  async function activityFor(root: string, owner: string, current?: Terminals): Promise<EngineeringActivity> {
    const lost = []
    for (const p of projects.values()) {
      if (p === current || !p.active().length || (await projectDirectoryId(p.root).catch(() => null)) === p.owner)
        continue
      for (const { info } of p.active()) {
        lost.push({ root: p.root, id: info.id, state: info.state, ...(info.pid && { pid: info.pid }) })
      }
    }
    const groups = await Promise.all([...projects.values()].map((p) => p.entries(root, owner)))
    const entries = groups.flat().sort((a, b) => a.startedAt - b.startedAt)
    const ids = new Set(current?.active().map((task) => task.info.id))
    for (const task of lost) ids.add(task.id)
    for (const row of entries) if (!row.endedAt || row.state === 'unknown') ids.add(row.id)
    const revision = revisions.get(root)
    const eventCursor = current?.events.cursor
    return {
      count: ids.size,
      lost,
      ...(revision && { revision }),
      ...(eventCursor && { eventCursor }),
      ...(entries.length && { entries }),
    }
  }

  // Project removal must also keep the caller that owns tasks in sibling checkouts.
  // A file transfer only needs the directories it reads or modifies to be idle.
  function inUse(root: string, directory: string | null, removingProject = false) {
    for (const project of projects.values()) {
      const tasks = project.active()
      if (removingProject && tasks.length && (project.root === root || project.owner === directory)) return true
      for (const { info, entryFile } of tasks) {
        if (
          info.tree === directory ||
          insideDirectory(root, info.cwd, true) ||
          (entryFile && insideDirectory(root, entryFile))
        )
          return true
      }
    }
    return false
  }

  // One process per launch button, even if a checkout is also open as its own project.
  const guard: LaunchGuard = (tree, recipe) => {
    if (tree.serving) throw new EngineeringError('serving')
    for (const p of projects.values()) {
      if (tree.buildRoot && p.active().some((r) => r.buildRoot === tree.buildRoot))
        throw new EngineeringError('building')
      if (p.active().some((r) => r.info.entry?.key === recipe.key)) throw new EngineeringError('busy')
    }
  }

  function getTerminals(root: string, owner: string) {
    if (closed) throw new EngineeringError('closed')
    const key = owner + '\0' + root
    const service = projects.get(key) ?? new Terminals(root, owner, activity)
    projects.set(key,service)
    return service
  }

  async function dispatch(
    request: Pick<Request, 'signal'>,
    body: Record<string, unknown>,
    scope?: Parameters<EngineeringHandler>[0],
  ) {
    if (closed) throw new EngineeringError('closed')
    if (body.op === 'point') return point(body.location)
    if (typeof body.root !== 'string') throw new EngineeringError('project', 400)
    const root = body.root
    const access = await requestProject({ root, session: null }, host).catch(() => undefined)
    const owner =
      access && !(access instanceof Response) && access.root === root
        ? await projectDirectoryId(root).catch(() => undefined)
        : undefined
    if (closed) throw new EngineeringError('closed')
    // Keep the original host reachable for stopping even when its project has gone missing.
    if ((!owner && body.op === 'runs') || body.op === 'stop') {
      const previous = [...projects.values()].find(
        (p) => p.root === root && p.owner !== owner && p.active().some((r) => !body.id || r.info.id === body.id),
      )
      if (previous) {
        if (body.op === 'runs') return previous.snapshot(body, request.signal, true)
        const task = previous.active().find((r) => r.info.id === body.id)
        if (task) {
          await task.stop()
          return { ...task.info, command: null }
        }
      }
    }
    if (!owner) throw new EngineeringError('project', 403)
    // A moved project can keep its directory identity but cannot inherit a terminal bound to the old path.
    const key = owner + '\0' + root
    if (body.op === 'activity') return activityFor(root, owner, projects.get(key))
    const terminals = getTerminals(root, owner)
    if (scope) {
      const result = await terminals.events.observe(body, scope, async (access) => {
        const value = await assistantAction({ host, terminals, guard }, access!, body)
        if (!scope.allowed()) throw new EngineeringError('denied', 403)
        return value
      })
      if (body.action === 'copy' || editActions.has(String(body.action))) invalidate(root)
      return result
    }
    if (body.op === 'events') return terminals.events.list(body.after, body.sessionId)
    if (body.op === 'stop' || body.op === 'preview') {
      // The other registration may stop or open a preview but cannot read or write the terminal.
      for (const foreign of projects.values()) {
        if (
          foreign === terminals ||
          typeof body.id !== 'string' ||
          !(await foreign.entries(root, owner, body.id)).length
        )
          continue
        if (body.op === 'preview') return foreign.dispatch(body, request.signal)
        await foreign.dispatch(body, request.signal)
        return { ok: true }
      }
    }
    switch (body.op) {
      case 'catalog':
        return catalog(root)
      case 'add':
        return add(root, body.branch, body.base)
      case 'checks':
        return { items: await checkResults(await target(root, body.tree)) }
      case 'changes':
        return changes(await target(root, body.tree))
      case 'patch':
        return patchFor(await target(root, owner), await target(root, body.tree), body.path)
      case 'review':
      case 'apply':
      case 'transfers':
      case 'reviewRollback':
      case 'rollback':
      case 'adopt':
      case 'retract':
        return terminals.events.observe(body, undefined, () =>
          transferRequest(host, root, owner, body, request.signal, inUse),
        )
      case 'discard':
      case 'undo':
      case 'remove': {
        const copy = await target(root, body.tree)
        if (inUse(copy.path, copy.id)) throw new EngineeringError('busy')
        if (body.op === 'remove') return remove(host, root, copy, body.head)
        return restore(host, root, copy, body)
      }
      case 'commands': {
        // The desk already supplied exact visible files. Do not enumerate Git worktrees on every file event.
        if (body.tree === undefined && body.paths !== undefined) {
          return { tree: owner, items: await commands({ path: root }, body.paths) }
        }
        const tree = await target(root, body.tree ?? owner, true)
        return { tree: tree.id, items: await commands(tree, body.paths) }
      }
      case 'launch':
      case 'start': {
        const tree = await target(root, body.tree, true)
        const task = body.op === 'launch' ? await reviewed(tree, body) : undefined
        request.signal.throwIfAborted()
        return terminals.events.observe(body, undefined, async () =>
          terminals.start(tree, task ? { ...body, command: task.command } : body, guard, task, undefined, () =>
            request.signal.throwIfAborted(),
          ),
        )
      }
      default:
        return terminals.dispatch(body, request.signal)
    }
  }
  const assist: EngineeringHandler = async (scope, input) => {
    if (!scope.allowed()) throw new EngineeringError('denied', 403)
    try {
      return (await dispatch(scope, { ...input, op: 'agent', root: scope.root }, scope)) as Record<string, unknown>
    } catch (error) {
      throw new Error(error instanceof EngineeringError ? error.reason : 'operation')
    }
  }
  return {
    assist,
    preview: previewTasks(host, getTerminals, guard, ended),
    busy: (root: string, directory: string | null) => inUse(root, directory, true),
    async handle(request: Request) {
      try {
        const body = await requestFields(request, 128 * 1024)
        if (body instanceof Response) return body
        const run = () => dispatch(request, body)
        const edit = ['add', 'remove', 'discard', 'undo', 'adopt', 'retract', 'apply', 'rollback'].includes(
          String(body.op),
        )
        const result = await (edit || body.op === 'start' || body.op === 'launch'
          ? withProjectRegistration(run)
          : run())
        if (edit && typeof body.root === 'string') invalidate(body.root)
        return Response.json(result)
      } catch (error) {
        const fault = error instanceof EngineeringError ? error : new EngineeringError('operation', 500)
        return Response.json({ error: fault.reason }, { status: fault.status })
      }
    },
    async close() {
      closed = true
      await Promise.all([...projects.values()].map((p) => p.close()))
    },
  }
}
