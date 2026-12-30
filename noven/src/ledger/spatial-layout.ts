import { readOriginalFaces } from './sticker-faces.ts'
import { bindLayout, resolveLayoutOwners } from './layout-owners.ts'
import { projectLayoutPath, type WorkspaceEntry } from './workspace-model.ts'
import { occupiedEntry, readProjectText, replaceProjectText, type AuthorizePublication } from './project-files.ts'
import { lstat, mkdir, realpath, unlink } from 'node:fs/promises'
import { join } from 'node:path'

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function layoutDestination(projectRoot: string, create: boolean): Promise<string> {
  const root = await realpath(projectRoot)
  const dir = join(root, '.noven')
  if (create) await mkdir(dir).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error })
  if (!(await lstat(dir)).isDirectory() || await realpath(dir) !== dir) throw new Error('Invalid project layout directory')
  const file = join(root, projectLayoutPath)
  const info = await lstat(file).catch(error => { if (missing(error)) return undefined; throw error })
  if (info && !info.isFile()) throw new Error('Invalid project layout file')
  return file
}

/**
 * Only a missing layout is empty; corrupt or inaccessible data must not be overwritten.
 * @param projectRoot Project containing this layout.
 * @param inventory Complete verified entries, 'full' to scan moved originals, or 'near'/omitted for fast verification.
 * @returns Both the decoded layout and the original text needed to detect a competing save.
 */
export async function readSpatialLayoutSnapshot(projectRoot: string, inventory?: readonly WorkspaceEntry[] | 'near' | 'full'): Promise<{
  raw: string | null; store: Record<string, unknown>
}> {
  const state = await readLayoutFile(projectRoot)
  if (state.raw !== null) await resolveLayoutOwners(projectRoot, state.store, inventory)
  return state
}

/** @returns The exact saved record, also needed while relocating its whole project. */
export async function readLayoutFile(projectRoot: string): Promise<{ raw: string | null; store: Record<string, unknown> }> {
  let raw: string | null
  try { raw = await readProjectText(await layoutDestination(projectRoot, false)) } catch (error) {
    if (missing(error)) return { raw: null, store: {} }
    throw error
  }
  if (raw === null) return { raw: null, store: {} }
  const parsed: unknown = JSON.parse(raw)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid spatial layout')
  const store = parsed as Record<string, unknown>
  readOriginalFaces(store)
  return { raw, store }
}

/**
 * Replace a validated document atomically. Call only from inside a layout transaction.
 * @param projectRoot Project containing this layout.
 * @param store Complete layout after the requested changes.
 * @param expected Previous layout text, null for first creation, or omitted to read the current file.
 * @param authorize Recheck a live grant just before committing the new layout.
 * @returns The exact text to retain as the next save's comparison base.
 */
export async function writeSpatialLayoutJsonAtomic(projectRoot: string, store: Record<string, unknown>, expected?: string | null, authorize?: AuthorizePublication): Promise<string> {
  return writeLayoutFile(projectRoot, await bindLayout(projectRoot, store), expected, authorize)
}

/** @returns The exact bytes committed for comparison or rollback. */
export async function writeLayoutFile(projectRoot: string, store: Record<string, unknown>, expected?: string | null, authorize?: AuthorizePublication): Promise<string> {
  const file = await layoutDestination(projectRoot, true)
  const raw = JSON.stringify(store)
  const base = expected === undefined ? (await readLayoutFile(projectRoot)).raw : expected
  await replaceProjectText(file, base, raw, { authorize })
  return raw
}

/**
 * Restore a layout without reformatting the original or overwriting a concurrent edit.
 * @param root Project that still owns the layout.
 * @param expected Exact content written when preparing the transfer.
 * @param original Layout before the transfer.
 */
export async function replaceSpatialLayoutText(root: string, expected: string, original: string | null) {
  const path = await layoutDestination(root, false)
  if (original !== null) await replaceProjectText(path, expected, original)
  else {
    if (await readProjectText(path) !== expected) throw occupiedEntry()
    await unlink(path)
  }
}

/** A card change refreshes its open views without reading every other work. */
export type SpatialReloadScope = 'appearance'
type ReloadListener = (root: string, scope?: SpatialReloadScope) => void
const reloadListeners = new WeakMap<object, ReloadListener>()

/**
 * Register the host's layout change dispatcher.
 * @param host Host associated with the request.
 * @param listener Callback for affected projects and scopes.
 * @returns A function that stops notifications for this listener.
 */
export function onSpatialReload(host: object, listener: ReloadListener): () => void {
  reloadListeners.set(host, listener)
  return () => { if (reloadListeners.get(host) === listener) reloadListeners.delete(host) }
}

/**
 * Notify open views after a successful commit.
 * @param host Host associated with the request.
 * @param root Authorized directory of the selected project.
 * @param scope Layout scope containing the affected desk.
 */
export function notifySpatialReload(host: object | undefined, root: string, scope?: SpatialReloadScope): void {
  if (host) reloadListeners.get(host)?.(root, scope)
}
