import { randomUUID } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'
import { projectDirectoryId, requestProject } from 'noven-ledger'
import { notifySpatialReload } from 'noven-ledger/workspace'
import type { WorkHost } from 'noven-host'
import type { Checkout, EngineeringScope } from 'noven-protocol'
import { withProjectRegistration } from '../workspace/project-queue.ts'
import { editActions, proposeEdit } from './assistant-files.ts'
import { findSources, readLines, readSource } from './source-index.ts'
import { sliceTailAtCodeUnitLimit } from './orca/search-context.ts'
import { checkResults } from './verification.ts'
import { changes } from './changes.ts'
import { add, catalog, target } from './git.ts'
import { commands, reviewed } from './recipes.ts'
import { EngineeringError } from './native.ts'
import type { LaunchGuard, Terminals } from './terminals.ts'

const summary = ({ id, kind, branch, head, base, locked, serving }: Checkout) => ({
  id,
  kind,
  branch,
  head,
  base,
  locked,
  serving,
})
type Options = { host: WorkHost; terminals: Terminals; guard: LaunchGuard }

/** Share the native project services. Never pass model-supplied objects through to the terminal dispatcher. */
export async function assistantAction(
  { host, terminals, guard }: Options,
  scope: EngineeringScope,
  input: Record<string, unknown>,
) {
  const { root, sessionId } = scope
  const { action, path } = input
  const check = () => {
    if (!scope.allowed()) throw new EngineeringError('denied', 403)
  }
  async function approved<T>(title: string, perform: () => Promise<T>) {
    check()
    if (!(await scope.approve(title))) throw new EngineeringError('denied', 403)
    // Never keep registration or file locks while waiting for the author.
    return withProjectRegistration(async () => {
      const project = await requestProject({ root, session: null }, host)
      if (
        project instanceof Response ||
        project.root !== root ||
        (await projectDirectoryId(root)) !== terminals.owner
      ) {
        throw new EngineeringError('stale')
      }
      check()
      return perform()
    })
  }
  check()
  if (action === 'inspect') {
    const { trees } = await catalog(root)
    return { trees: trees.filter((row) => row.kind !== 'external' && !row.missing).map(summary) }
  }
  if (action === 'copy') {
    const { branch, base } = input
    if (
      typeof branch !== 'string' ||
      typeof base !== 'string' ||
      !/^[\p{L}\p{N}._/-]{1,100}$/u.test(branch) ||
      !/^[a-f0-9]{40,64}$/.test(base)
    )
      throw new EngineeringError('branch')
    const copy = await approved(
      '从提交 ' + base.slice(0, 10) + ' 创建独立副本 · ' + branch + '（不含未提交的改动）',
      () => add(root, branch, base, check),
    )
    scope.report('建立副本 · ' + branch)
    return { tree: summary(copy) }
  }
  if (action === 'status' || action === 'stop') {
    const run = await terminals.result(sessionId, input.id, action === 'stop' ? 0 : input.waitMs, scope.signal)
    check()
    if (action === 'stop') {
      await approved('停止任务 · ' + run.info.command, async () => {
        await terminals.delegated(sessionId, input.id).stop()
      })
      scope.report('停止任务 · ' + run.info.entry?.path)
    }
    terminals.delegated(sessionId, input.id)
    check()
    const { id, tree, state, exitCode, endedAt, previewPort } = run.info
    const recent = run.read(0)
    return {
      id,
      tree,
      state,
      exitCode,
      endedAt,
      previewPort,
      output: sliceTailAtCodeUnitLimit(stripVTControlCharacters(recent.output), 4096),
      truncated: recent.truncated || recent.output.length > 4096,
    }
  }
  if (
    typeof action !== 'string' ||
    !(editActions.has(action) || ['read', 'list', 'search', 'commands', 'changes', 'launch'].includes(action))
  )
    throw new EngineeringError('invalid')
  const tree = await target(root, input.tree, action === 'commands' || action === 'launch')
  if (action === 'list' || action === 'search') return findSources(tree, input, check)
  if (action === 'read') return readLines(tree, input)
  if (action === 'commands') {
    if (path !== undefined) {
      await readSource(tree, path)
      return { items: await commands(tree, [path]) }
    }
    const items = await commands(tree)
    const visible = new Set<string>()
    for (const name of new Set(items.map((item) => item.path))) {
      check()
      if (await readSource(tree, name).catch(() => undefined)) visible.add(name)
    }
    return { items: items.filter((item) => visible.has(item.path)) }
  }
  if (action === 'changes') return { ...(await changes(tree)), checks: await checkResults(tree) }
  if (editActions.has(action)) {
    const change = await proposeEdit(host, scope, tree, input, check)
    const result = await approved([change.title, change.detail].filter(Boolean).join('\n'), change.commit)
    notifySpatialReload(host.root, tree.path)
    scope.report(change.title)
    return result
  }
  if (action === 'launch') {
    await readSource(tree, path)
    const item = await reviewed(tree, input)
    const label = tree.kind === 'managed' ? '副本 ' + tree.branch : '项目原目录'
    const title = [
      label + ' · ' + item.path,
      item.command,
      item.detail,
      '以本机账户运行，可访问项目外文件。助手可读取这次任务最近的 4096 个输出字符。',
    ]
      .filter(Boolean)
      .join('\n')
    const run = await approved(title, async () => {
      const fresh = await target(root, tree.id, true)
      if (fresh.head !== tree.head || fresh.path !== tree.path || fresh.kind !== tree.kind)
        throw new EngineeringError('stale')
      await readSource(fresh, path)
      const exact = await reviewed(fresh, input)
      check()
      return terminals.start(fresh, { command: exact.command, requestId: randomUUID() }, guard, exact, sessionId, check)
    })
    scope.report('启动任务 · ' + label + ' · ' + item.path)
    return { id: run.id, state: run.state }
  }
  throw new EngineeringError('invalid')
}
