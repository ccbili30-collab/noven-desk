import type { Checkout, ReviewedFile, TransferReview } from 'noven-protocol'
import { baseFiles, modification, wholeFile } from './base-files.ts'
import { describeChecks } from './verification.ts'
import { trackedSources } from './tracked-sources.ts'
import { changes, preview } from './changes.ts'
import { EngineeringError } from './native.ts'
import { fingerprint } from './source.ts'
import { discarded, matches, proof, slot, stamp, stale, type Slot } from './source-mutations.ts'
import { adoptedNames, latestEntries, previousBytes, type Batch, type Entry, type Journal } from './transfer-records.ts'

export interface Step {
  entry: Entry
  place: Slot
  from?: Slot
  text?: string
  view: ReviewedFile
  source?: Slot
}
type Bases = Awaited<ReturnType<typeof baseFiles>>
export function select(paths: unknown, available: string[]) {
  if (paths === undefined) {
    if (available.length > 100) throw new EngineeringError('large')
    return [...available].sort()
  }
  if (
    !Array.isArray(paths) ||
    !paths.length ||
    paths.length > 100 ||
    new Set(paths).size !== paths.length ||
    paths.some((path) => typeof path !== 'string' || !path || path.includes('\0'))
  )
    throw new EngineeringError('invalid', 400)
  if (paths.some((path) => !available.includes(path))) stale()
  return [...paths].sort() as string[]
}

function fullDiff(path: string, before: string, after: string, header = '') {
  const left = wholeFile(path, before, false),
    right = wholeFile(path, after, true)
  const patch = preview(header + left.diff + '\n' + right.diff)
  return { ...patch, limited: patch.limited || left.limited || right.limited }
}

function moveView(from: string, path: string, reverse: boolean, before: string, after: string): ReviewedFile {
  const diff = 'rename from ' + (reverse ? path : from) + '\nrename to ' + (reverse ? from : path)
  const patch = before === after ? { diff, limited: false } : fullDiff(path, before, after, diff + '\n')
  return { kind: 'move', from, path, ...patch }
}

type Latest = ReturnType<typeof latestEntries>
async function proposing(
  origin: Checkout,
  copy: Checkout,
  path: string,
  base: Bases,
  latest: Latest,
): Promise<Step | undefined> {
  const place = await slot(origin.path, path)
  const source = await slot(copy.path, path)
  const before = place.file,
    after = source.file
  const version = await base(path)
  const prior = latest.get(path)
  if (prior) {
    if (prior.batch.state !== 'applied' || prior.batch.sourceId !== copy.id || !matches(before, prior.after)) stale()
    if (before?.content === after?.content && !!((before?.mode ?? 0) & 0o100) === !!((after?.mode ?? 0) & 0o100)) return
  } else {
    if (version?.content !== before?.content) stale()
    if (before && process.platform !== 'win32' && !!(before.mode & 0o100) !== version?.executable) stale()
  }
  const history = prior ? { previous: { id: prior.batch.id, ...(before && { text: before.content }) } } : {}
  if (!before && after) {
    const mode = after.mode & 0o755
    return {
      place,
      source,
      text: after.content,
      entry: {
        kind: 'create',
        path,
        copyFileId: after.fileId,
        ...history,
        after: { ...stamp(after), fileId: '', mode },
      },
      view: { kind: 'create', path, executable: !!(mode & 0o100), ...wholeFile(path, after.content, true) },
    }
  }
  if (!before) stale()
  if (!after)
    return {
      place,
      source,
      entry: { kind: 'delete', path, ...history, before: stamp(before) },
      view: { kind: 'delete', path, ...wholeFile(path, before.content, false) },
    }
  if (!!(before.mode & 0o100) !== !!(after.mode & 0o100)) stale()
  const patch = prior
    ? fullDiff(path, before.content, after.content)
    : await modification(copy.path, origin.head, path, before.content, after.content, false)
  return {
    place,
    source,
    text: after.content,
    entry: {
      kind: 'edit',
      copyFileId: after.fileId,
      ...history,
      path,
      before: stamp(before),
      after: { ...stamp(before), hash: fingerprint([after.content]) },
    },
    view: { kind: 'edit', path, ...patch },
  }
}

// File identities survive a Noven save. Paths and equal bytes by themselves do not establish a move.
async function movedNames(copy: Checkout, available: string[], added: string[], records: Journal) {
  const pairs = new Map<string, string>()
  const names = adoptedNames(copy, records, await trackedSources(copy.id))
  for (const path of added) {
    const file = (await slot(copy.path, path).catch(() => undefined))?.file
    const prior = file && names.get(file.fileId)
    if (prior && prior !== path && available.includes(prior)) pairs.set(path, prior)
  }
  return pairs
}

function pairMoves(steps: Step[], pairs: Map<string, string>, review: TransferReview) {
  const paired = new Set<Step>()
  for (const [path, from] of pairs) {
    const step = steps.find((row) => row.entry.path === path && row.entry.kind === 'create')
    const prior = steps.find((row) => row.entry.path === from && row.entry.kind === 'delete')
    if (!step && !prior) continue
    const before = prior?.entry.before,
      after = step?.entry.after
    if (!step || !prior || !before || !after || !!(before.mode & 0o100) !== !!(after.mode & 0o100)) {
      review.conflicts.push({ path, reason: 'move' })
      continue
    }
    step.from = prior.place
    step.entry = {
      ...prior.entry,
      kind: 'move',
      from,
      path,
      before,
      copyFileId: step.source!.file!.fileId,
      after: { ...before, hash: after.hash },
    }
    step.view = moveView(from, path, false, prior.place.file!.content, step.text!)
    if (before.hash === after.hash) delete step.text
    paired.add(prior)
  }
  return steps.filter((step) => !paired.has(step))
}

async function reverting(
  origin: Checkout,
  batch: Batch,
  entry: Entry,
  base: Bases,
  records: Journal,
  latest: Latest,
  preceding: Latest | undefined,
): Promise<Step | undefined> {
  const { before, after, kind, path, from } = entry
  const place = await slot(origin.path, path)
  const original = from ? await slot(origin.path, from) : place
  if (latest.get(path)?.batch !== batch || (from && latest.get(from)?.batch !== batch)) stale()
  const originalText = previousBytes(entry, records, (await base(from ?? path))?.content)
  // The source's previous contents and the vacancy at the destination
  // can come from different moves. Check each against its own history.
  if (from && (await base(path))) {
    const prior = preceding?.get(path)
    if (!prior || prior.after || prior.batch.state !== 'applied' || prior.batch.sourceId !== batch.sourceId) stale()
  }
  if (originalText !== undefined ? fingerprint([originalText]) !== before?.hash : !!before) stale()
  // A crash can leave some entries untouched or already restored. Never infer permission from absence.
  if (batch.state !== 'applied' && matches(original.file, before) && (!from || !place.file)) return
  if (kind === 'move') {
    if (
      !from ||
      !before ||
      originalText === undefined ||
      !place.file ||
      original.file ||
      (!matches(place.file, after) && !(batch.state !== 'applied' && matches(place.file, before)))
    )
      stale()
    const text = originalText
    return {
      place,
      from: original,
      entry,
      view: moveView(from, path, true, place.file.content, text),
      ...(text !== place.file.content && { text }),
    }
  }
  if (!matches(place.file, after)) stale()
  if (kind === 'create' && place.file && originalText === undefined)
    return { place, entry, view: { kind, path, ...wholeFile(path, place.file.content, false) } }
  if (originalText === undefined || !before) stale()
  if (kind === 'delete' && !place.file) {
    await discarded(origin.path, path, before)
    return { place, entry, view: { kind, path, ...wholeFile(path, originalText, true) } }
  }
  if (kind !== 'edit' || !place.file || before.fileId !== after?.fileId) stale()
  const patch = entry.previous
    ? fullDiff(path, place.file.content, originalText)
    : await modification(origin.path, origin.head, path, place.file.content, originalText, true)
  return { place, entry, text: originalText, view: { kind, path, ...patch } }
}

export type Plan = Awaited<ReturnType<typeof prepareTransfer>>
export async function prepareTransfer(
  origin: Checkout,
  source: Checkout | Batch,
  selection: unknown,
  records: Journal,
) {
  if (origin.kind !== 'project' || !origin.head || origin.locked) stale()
  const batch = 'items' in source ? source : undefined
  const copy = 'kind' in source ? source : undefined
  const entries = new Map(batch?.items.filter((item) => !item.reverted).map((item) => [item.path, item]))
  const latest = latestEntries(origin, records.batches)
  const preceding =
    batch && batch.items.some((item) => item.from)
      ? latestEntries(origin, records.batches.slice(records.batches.indexOf(batch) + 1))
      : undefined
  let available = [...entries.keys()]
  let pairs = new Map<string, string>()
  if (copy) {
    if (
      copy.kind !== 'managed' ||
      copy.locked ||
      copy.sourceBranch !== origin.branch ||
      copy.base !== origin.head ||
      copy.head !== origin.head
    )
      stale()
    const list = await changes(copy)
    if (list.limited && selection === undefined) throw new EngineeringError('large')
    available = list.files.filter((item) => !item.restorable).map((item) => item.path)
    for (const [path, prior] of latest)
      if (prior.batch.sourceId === copy.id && !available.includes(path)) available.push(path)
    if (available.length <= 500)
      pairs = await movedNames(
        copy,
        available,
        [
          ...new Set([
            ...list.files.filter((row) => row.untracked).map((row) => row.path),
            ...[...latest]
              .filter(([, prior]) => prior.batch.sourceId === copy.id && !prior.after)
              .map(([path]) => path),
          ]),
        ],
        records,
      )
  } else if (batch?.project !== origin.id || batch.base !== origin.head || batch.branch !== origin.branch) stale()
  const requested = select(selection, available)
  const selectedNames = new Set(requested)
  for (const [path, from] of pairs)
    if (selectedNames.has(path) || selectedNames.has(from)) {
      selectedNames.add(path)
      selectedNames.add(from)
    }
  const selected = selectedNames.size ? select([...selectedNames], available) : []
  const review: TransferReview = { base: origin.head, branch: origin.branch, files: [], conflicts: [] }
  const paths = selected.flatMap((path) => [path, ...(entries.get(path)?.from ? [entries.get(path)!.from!] : [])])
  const steps: Step[] = []
  const proofs: unknown[] = []
  if (paths.length) {
    const base = await baseFiles(origin, paths, copy)
    const names = new Set<string>()
    for (const path of selected) {
      try {
        const normalized = path.normalize('NFC').toLowerCase()
        if (names.has(normalized)) throw new EngineeringError('ambiguous')
        names.add(normalized)
        const step = copy
          ? await proposing(origin, copy, path, base, latest)
          : await reverting(origin, batch!, entries.get(path)!, base, records, latest, preceding)
        if (!step) {
          ;(review.already ??= []).push(path)
          continue
        }
        proofs.push([proof(step.place), step.source && proof(step.source), step.from && proof(step.from)])
        steps.push(step)
      } catch (error) {
        review.conflicts.push({ path, reason: error instanceof EngineeringError ? error.reason : 'unsupported' })
      }
    }
  }
  const actions = copy ? pairMoves(steps, pairs, review) : steps
  review.files = actions.map((step) => step.view)
  for (const file of review.files) if (file.limited) review.conflicts.push({ path: file.path, reason: 'large' })
  if (review.files.reduce((n, file) => n + Buffer.byteLength(file.diff), 0) > 2 * 1024 * 1024)
    throw new EngineeringError('large')
  if (copy) await describeChecks(review, copy, selected.length !== available.length)
  if (selected.length && (batch || actions.length) && !review.conflicts.length) {
    review.token = fingerprint([
      copy ? 'apply' : 'rollback',
      origin.id,
      records.revision,
      copy?.id,
      copy?.branch,
      batch?.id,
      selection === undefined ? null : requested,
      selected,
      proofs,
      review,
    ])
  }
  return { review, steps: actions, selected: copy ? actions.map((step) => step.entry.path) : selected, batch, copy }
}
