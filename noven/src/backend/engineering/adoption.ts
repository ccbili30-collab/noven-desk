/**
 * [设计意图] 原有单文件按钮和整批操作共用预览、权限核对和恢复记录。
 * 只接受原窗口选择的副本和逐次预览产生的凭据。助手无权调用该入口。
 */
import { withProjectLock } from 'noven-ledger'
import type { WorkHost } from 'noven-host'
import type { ChangePatch, Checkout, Transfer } from 'noven-protocol'
import { inspect } from './changes.ts'
import { target } from './git.ts'
import { EngineeringError } from './native.ts'
import { fingerprint, sourceFile } from './source.ts'
import { stale } from './source-mutations.ts'
import { executeTransfer } from './transfer-execute.ts'
import { journal, previousEdit, summary, type Journal } from './transfer-records.ts'
import { prepareTransfer, type Plan } from './transfer-review.ts'

async function single(
  origin: Checkout,
  tree: Checkout,
  path: string,
  records: Journal,
  { patch, edit }: Awaited<ReturnType<typeof inspect>>,
) {
  if (!patch.diff || patch.limited || !origin.head || origin.locked) return
  const copy = tree.kind === 'managed'
  if (copy && (tree.base !== origin.head || tree.sourceBranch !== origin.branch || !edit || patch.action !== 'discard'))
    return
  const file = await sourceFile(origin.path, path)
  if (!file) return
  let plan: Plan
  if (copy && edit && file.content === edit.backup.original) {
    plan = await prepareTransfer(origin, tree, [path], records)
  } else {
    if (copy && edit?.content !== file.content) return
    const batch = await previousEdit(origin, path, records, file.mode)
    if (!batch) return
    plan = await prepareTransfer(origin, batch, [path], records)
  }
  if (!plan.review.token || plan.steps[0]?.entry.kind !== 'edit') return
  const op = plan.copy ? 'adopt' : 'retract'
  const token = fingerprint([op, tree.id, tree.branch, patch.token, patch.diff, plan.review.token])
  const transfer: Transfer = { op, token, branch: origin.branch, diff: plan.steps[0].view.diff }
  return { transfer, plan }
}

export async function patchFor(origin: Checkout, tree: Checkout, path: unknown): Promise<ChangePatch> {
  const review = await inspect(tree, path)
  const { patch } = review
  if (typeof path !== 'string' || (tree.kind === 'managed' && patch.action !== 'discard')) return patch
  const prepared = await single(origin, tree, path, await journal(origin), review).catch(() => undefined)
  if (prepared) return { ...patch, transfer: prepared.transfer }
  return tree.kind === 'managed' ? { ...patch, conflict: true } : patch
}

export async function transferRequest(
  host: WorkHost,
  root: string,
  owner: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  busy: (path: string, id: string) => boolean,
) {
  const { op, paths, path, token } = body
  const needsCopy = op === 'review' || op === 'apply' || op === 'adopt' || op === 'retract'
  const tree = needsCopy ? await target(root, body.tree) : undefined
  const write = op === 'apply' || op === 'rollback' || op === 'adopt' || op === 'retract'
  if (write && (busy(root, owner) || (tree && busy(tree.path, tree.id)))) throw new EngineeringError('busy')
  if (write && typeof token !== 'string') throw new EngineeringError('invalid', 400)
  const run = async () => {
    const origin = await target(root, owner)
    const current = tree ? await target(root, tree.id) : undefined
    const records = await journal(origin)
    if (op === 'transfers') return { items: records.batches.map(summary) }
    if (op === 'adopt' || op === 'retract') {
      if (typeof path !== 'string' || !current) throw new EngineeringError('invalid', 400)
      const prepared = await single(origin, current, path, records, await inspect(current, path))
      if (!prepared || prepared.transfer.op !== op || prepared.transfer.token !== token) stale()
      return executeTransfer(host, origin, records, prepared.plan, prepared.plan.review.token, signal)
    }
    const source = current ?? records.find(body.id)
    const plan = await prepareTransfer(origin, source, paths, records)
    return write ? executeTransfer(host, origin, records, plan, token, signal) : plan.review
  }
  return write ? withProjectLock(root, () => (tree ? withProjectLock(tree.path, run) : run())) : run()
}
