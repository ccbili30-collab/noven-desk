import { stripVTControlCharacters } from 'node:util'
import { projectDirectoryId, requestProject } from 'noven-ledger'
import type { WorkHost } from 'noven-host'
import type {
  PreviewProgress,
  PreviewReporter,
  PreviewService
} from '../../protocol/preview-task.d.ts'
import { withProjectRegistration } from '../workspace/project-queue.ts'
import { target } from './git.ts'
import { EngineeringError } from './native.ts'
import { reviewed } from './recipes.ts'
import type { LaunchGuard, Terminals } from './terminals.ts'
import type { Run } from './run.ts'

/** Report milestones from the reviewed recipe only. No program output, paths or addresses cross this channel. */
function observeBuild(notify?: PreviewReporter) {
  let tail = ''
  const seen = new Set<PreviewProgress>()
  return {
    output(chunk: string) {
      if (!notify) return
      tail = (tail + stripVTControlCharacters(chunk)).slice(-2048)
      const step = /command not found: node\b|node: .*not found/.test(tail)
        ? 'noNode'
        : /\bspawn(?:Sync)? npm ENOENT\b|command not found: npm\b/.test(tail)
          ? 'noNpm'
          : /\berror TS\d{4,5}\b/.test(tail)
            ? 'codeIssue'
            : /http:\/\/127\.0\.0\.1:\d+/.test(tail)
              ? 'listening'
              : tail.includes('共用控件检查通过')
                ? 'bundling'
                : tail.includes('> node scripts/verify-controls.mjs')
                  ? 'controls'
                  : tail.includes('> tsc -p tsconfig.json')
                    ? 'checking'
                    : undefined
      if (!step || seen.has(step)) return
      seen.add(step)
      notify(step)
    }
  }
}

/** The UI can borrow a verified running preview. Only a build it started can be stopped here. */
export function previewTasks(
  host: WorkHost,
  terminals: (root: string, owner: string) => Terminals,
  guard: LaunchGuard,
  ended?: (id: string, unknown: boolean) => void
): PreviewService {
  const owned = new Map<string, Run>()
  const ids = new WeakMap<Run, string>()
  const connected = new WeakSet<Run>()
  function track(run: Run) {
    if (connected.has(run)) return
    connected.add(run)
    void run.finished.then(() => {
      const key = ids.get(run)
      // Unknown runs are still counted by the terminal service. A stop for their
      // ticket must report the same state even if launch never reached ready.
      if (key && run.info.state !== 'unknown') owned.delete(key)
      ended?.(run.info.id, run.info.state === 'unknown')
    })
  }
  return async (task, signal, progress) => {
    const { op, root, directoryId } = task
    try {
      signal.throwIfAborted()
      if (op === 'stop') {
        const run = owned.get(task.id)
        if (!run || run.info.cwd !== root || run.info.tree !== directoryId)
          return { state: 'ended' }
        await run.stop()
        return { state: run.info.state === 'unknown' ? 'unknown' : 'stopped' }
      }
      async function check() {
        const project = await requestProject({ root, session: null }, host)
        if (
          project instanceof Response ||
          project.root !== root ||
          (await projectDirectoryId(root)) !== directoryId
        )
          throw new EngineeringError('project')
        signal.throwIfAborted()
      }
      await check()
      if (op === 'plan' || op === 'build') {
        const launched = await withProjectRegistration(async () => {
          const tree = await target(root, directoryId, true)
          const step = tree.recipes?.find((item) => item.id === 'preview')
          if (!step || tree.serving)
            throw new EngineeringError(tree.serving ? 'serving' : 'missing')
          if (task.op === 'plan') return { command: step.command, stamp: step.stamp }
          const recipe = await reviewed(tree, { path: step.path, key: step.key, stamp: task.stamp })
          await check()
          const service = terminals(root, directoryId)
          const info = await service.start(
            tree,
            { command: recipe.command, requestId: task.requestId },
            guard,
            recipe,
            undefined,
            () => signal.throwIfAborted(),
            observeBuild(progress)
          )
          const run = service.active().find((item) => item.info.id === info.id)
          if (!run) throw new EngineeringError('launch')
          owned.set(task.requestId, run)
          ids.set(run, task.requestId)
          track(run)
          return run
        })
        if ('command' in launched) return launched
        const cancel = () => {
          void launched.stop()
        }
        signal.addEventListener('abort', cancel, { once: true })
        try {
          signal.throwIfAborted()
          await launched.waitForPreview()
          await check()
          const { url } = await launched.preview()
          signal.throwIfAborted()
          return { id: launched.info.id, url, state: 'ready' }
        } catch (error) {
          await launched.stop()
          if (launched.info.state === 'unknown') return { state:'unknown' }
          throw error
        } finally {
          signal.removeEventListener('abort', cancel)
        }
      }
      const run = terminals(root, directoryId)
        .active()
        .find((item) => item.info.id === task.id && item.info.tree === directoryId)
      if (!run || run.info.state !== 'running' || !run.info.previewPort) return { state: 'ended' }
      // A managed build dies with its main window. Reuse that window in its own
      // conversation. Do not let a second attachment lose work when the first exits.
      if (ids.has(run)) return { failure: 'busy' }
      const { url } = await run.preview()
      track(run)
      return { id: run.info.id, url, state: 'ready' }
    } catch (error) {
      return { failure: error instanceof EngineeringError ? error.reason : 'launch' }
    }
  }
}
