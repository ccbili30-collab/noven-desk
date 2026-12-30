/** Record the checked source version and result. Terminal text stays in its revocable buffer. */
import { join } from 'node:path'
import { projectDirectoryId, readProjectText, replaceProjectText, resolveAppHome, withStorageQueue } from 'noven-ledger'
import type { Checkout, EngineeringCheck, Recipe, TerminalRun, TransferReview } from 'noven-protocol'
import { changes } from './changes.ts'
import { target } from './git.ts'
import { reviewed } from './recipes.ts'
import { fingerprint } from './source.ts'
import { slot, stamp, stale } from './source-mutations.ts'

interface Record extends Omit<EngineeringCheck, 'current'> {
  version: string | null
}
const storage = (tree: Checkout) => join(resolveAppHome(), 'checks-' + tree.id + '.json')

/**
 * [设计意图] 只为同一份可核对的改动背书。执行前、结束时、作者查看时都检查副本。
 * 不完整的列表、未识别的文件或人工接管都保留运行结果，但不能证明当前改动通过。
 */
async function version(tree: Checkout) {
  if (tree.kind === 'external' || !tree.head || tree.locked || (await projectDirectoryId(tree.path)) !== tree.id)
    return null
  const list = await changes(tree)
  if (list.limited) return null
  const rows = []
  const paths = list.files
    .filter((file) => !file.restorable)
    .map((file) => file.path)
    .sort()
  if (paths.length > 100) return null
  for (const path of paths) {
    const { file } = await slot(tree.path, path)
    rows.push([path, file && stamp(file)])
  }
  return fingerprint([tree.id, tree.branch, tree.head, list.base, rows])
}

async function read(file: string) {
  const raw = await readProjectText(file)
  const rows: Record[] = raw ? JSON.parse(raw) : []
  return { rows, raw }
}

const recent = 32

/** Keep the history window bounded independently of outstanding failures.
 * Only a completed rerun of this command on these bytes can clear one. */
function unresolved(rows: Record[]) {
  const failures = new Map<string, Record>()
  for (const row of rows) {
    if (!row.version) continue
    const key = row.version + ':' + row.key
    if (row.state === 'failed' || row.state === 'timeout') failures.set(key, row)
    if (row.state === 'succeeded') failures.delete(key)
  }
  return new Set(failures.values())
}

async function results(tree: Checkout) {
  if (tree.kind === 'external' || !tree.head) return { checks: [] }
  const file = storage(tree)
  return withStorageQueue(file, async () => {
    const { rows } = await read(file)
    if (!rows.length) return { checks: [] }
    const snapshot = await version(tree).catch(() => null)
    const current = (row: Record) => snapshot !== null && row.version === snapshot
    const failures = [...unresolved(rows)].filter(current)
    const visible = new Set(failures.slice(-recent))
    for (let i = rows.length - 1; i >= 0 && visible.size < recent; i--) visible.add(rows[i]!)
    const checks = rows
      .filter((row) => visible.has(row))
      .map((row) => {
        const { version: _, ...check } = row
        return { ...check, current: current(row) }
      })
    return { checks, failed: failures.at(-1) }
  })
}

export async function checkResults(tree: Checkout): Promise<EngineeringCheck[]> {
  return (await results(tree)).checks
}

export async function describeChecks(review: TransferReview, tree: Checkout, partial: boolean) {
  const { checks, failed } = await results(tree)
  review.checks = checks
  const latest = [...new Map(checks.map((check) => [check.key, check])).values()]
  if (failed) {
    review.validation = 'failed'
    review.conflicts.push({ path: failed.path, reason: 'failed' })
  } else if (partial) review.validation = 'partial'
  else if (!checks.length) review.validation = 'untested'
  else review.validation = latest.every((item) => item.current && item.state === 'succeeded') ? 'passed' : 'stale'
}

export async function prepareCheck(root: string, tree: Checkout, task?: Recipe) {
  if (!task || tree.kind === 'external' || !tree.head || !['build', 'test', 'check'].includes(task.id)) return
  const file = storage(tree)
  const before = await version(tree).catch(() => null)
  const verify = async () => {
    const current = await target(root, tree.id, true)
    if (current.head !== tree.head || current.path !== tree.path || current.locked || current.kind !== tree.kind)
      stale()
    await reviewed(current, { ...task })
    return current
  }
  await verify()
  return (run: TerminalRun, completed: boolean, manual: boolean) =>
    withStorageQueue(file, async () => {
      const { rows, raw } = await read(file)
      const snapshot =
        completed &&
        !manual &&
        before &&
        (await verify()
          .then(version)
          .catch(() => null))
      const { id, startedAt, endedAt, exitCode } = run
      const row: Record = {
        id,
        kind: task.id,
        key: task.key,
        path: task.path,
        startedAt,
        state: completed ? run.state : 'unknown',
        ...(completed && endedAt && { endedAt }),
        ...(completed && exitCode !== undefined && { exitCode }),
        version: snapshot && snapshot === before ? before : null,
      }
      // An interrupted run persists as unknown, never as a lingering success.
      const history = rows
        .filter((item) => item.id !== id)
        .concat(row)
        .sort((a, b) => a.startedAt - b.startedAt)
      const failures = unresolved(history)
      const next = history.filter((item, i) => i >= history.length - recent || failures.has(item))
      await replaceProjectText(file, raw, JSON.stringify(next))
    })
}
