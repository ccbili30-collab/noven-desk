import type { WorkHost } from 'noven-host'
import type { Checkout } from 'noven-protocol'
import { notifySpatialReload } from 'noven-ledger/workspace'
import { baseFiles } from './base-files.ts'
import { catalog } from './git.ts'
import { EngineeringError } from './native.ts'
import {
  discardSource,
  matches,
  proof,
  moveSource,
  releaseFolders,
  rememberPlacement,
  restoreSource,
  slot,
  stale,
  writeText,
  type Writer,
} from './source-mutations.ts'
import { startRecord, type Batch, type Journal } from './transfer-records.ts'
import { prepareTransfer, type Plan, type Step } from './transfer-review.ts'

async function sameProject(origin: Checkout, copy?: Checkout) {
  const { trees } = await catalog(origin.path, false)
  for (const expected of copy ? [origin, copy] : [origin]) {
    const current = trees.find((tree) => tree.id === expected.id)
    if (
      !current ||
      current.kind !== expected.kind ||
      current.locked ||
      current.missing ||
      current.branch !== expected.branch ||
      current.head !== expected.head ||
      current.path !== expected.path
    )
      stale()
  }
}

async function stillReviewed(origin: Checkout, step: Step, copy?: Checkout) {
  await sameProject(origin, copy)
  const names = step.entry.from ? [step.entry.from, step.entry.path] : [step.entry.path]
  const base = await baseFiles(origin, names, copy)
  for (const name of names) await base(name)
  if (copy && step.source) {
    const current = await slot(copy.path, step.source.path)
    if (JSON.stringify(proof(current)) !== JSON.stringify(proof(step.source))) stale()
    if (step.entry.from && (await slot(copy.path, step.entry.from)).file) stale()
  }
}

async function publish(writer: Writer, step: Step, records: Journal, undo: boolean) {
  const { entry, place, from, text } = step
  switch (entry.kind) {
    case 'move':
      if (!from) stale()
      if (undo) {
        if (text !== undefined) await writeText(writer, place, text)
        const ready = text !== undefined ? await slot(place.root, place.path) : place
        if (!matches(ready.file, entry.before)) stale()
        await moveSource(writer, ready, from, entry.placement)
      } else {
        entry.placement = await rememberPlacement(from)
        await records.save()
        await moveSource(writer, from, place)
        if (text !== undefined) {
          const ready = await slot(place.root, place.path)
          if (!matches(ready.file, entry.before)) stale()
          await writeText(writer, ready, text)
        }
      }
      break
    case 'edit':
      if (text === undefined) stale()
      await writeText(writer, place, text)
      break
    case 'delete':
      if (undo) await restoreSource(writer, place, entry.before ?? stale())
      else await discardSource(writer, place)
      break
    case 'create':
      if (undo) await discardSource(writer, place)
      else {
        const after = entry.after ?? stale()
        await writeText(writer, place, text ?? stale(), after.mode, async (id) => {
          // Record the actual identity while the new file is still private.
          after.fileId = id
          await records.save()
        })
      }
      break
  }
  const current = await slot(place.root, entry.path)
  if (!matches(current.file, undo ? (from ? undefined : entry.before) : entry.after)) stale()
  if (from && !matches((await slot(from.root, from.path)).file, undo ? entry.before : undefined)) stale()
}

async function reverse(origin: Checkout, records: Journal, plan: Plan, writer: Writer) {
  const batch = plan.batch ?? stale()
  const state = batch.state
  batch.state = 'reverting'
  await records.save()
  for (const step of [...plan.steps].reverse()) {
    await stillReviewed(origin, step)
    await publish(writer, step, records, true)
  }
  for (const item of batch.items) if (plan.selected.includes(item.path)) item.reverted = true
  await releaseFolders(writer.host, origin.path, batch.folders)
  batch.state = batch.items.every((row) => row.reverted) ? 'reverted' : state
  await records.save()
}

/** A failed apply may only compensate the exact bytes it published. Interference leaves a visible recovery record. */
async function compensate(origin: Checkout, batch: Batch, records: Journal, writer: Writer) {
  const plan = await prepareTransfer(origin, batch, undefined, records)
  if (!plan.review.token) {
    const safe = plan.selected.filter((path) => !plan.review.conflicts.some((item) => item.path === path))
    if (safe.length) {
      const subset = await prepareTransfer(origin, batch, safe, records)
      if (subset.review.token) await reverse(origin, records, subset, writer)
    }
    throw new EngineeringError('recovery')
  }
  await reverse(origin, records, plan, writer)
}

export async function executeTransfer(
  host: WorkHost,
  origin: Checkout,
  records: Journal,
  plan: Plan,
  token: unknown,
  signal: AbortSignal,
) {
  if (!plan.review.token || plan.review.token !== token) stale()
  const { copy } = plan
  const writer: Writer = { host, created: new Map(), check: () => signal.throwIfAborted() }
  await sameProject(origin, copy)
  writer.check()
  const batch =
    plan.batch ??
    startRecord(
      origin,
      copy!,
      plan.steps.map((step) => step.entry),
    )
  try {
    if (!copy) await reverse(origin, records, plan, writer)
    else {
      records.batches.unshift(batch)
      writer.folder = async (path, id) => {
        batch.folders.push([path, id])
        await records.save()
      }
      await records.save()
      try {
        for (const step of plan.steps) {
          await stillReviewed(origin, step, copy)
          await publish(writer, step, records, false)
        }
        await sameProject(origin, copy)
        for (const { entry } of plan.steps) {
          if (!matches((await slot(origin.path, entry.path)).file, entry.after)) stale()
          if (entry.from && (await slot(origin.path, entry.from)).file) stale()
        }
        batch.state = 'applied'
        await records.save()
      } catch {
        batch.state = 'applying'
        await compensate(origin, batch, records, { ...writer, check: () => {} }).catch(() => {
          throw new EngineeringError('recovery')
        })
        stale()
      }
    }
    return { ok: true, id: batch.id, paths: plan.selected }
  } catch (error) {
    if (error instanceof EngineeringError) throw error
    throw new EngineeringError('recovery')
  } finally {
    notifySpatialReload(host.root, origin.path)
  }
}
