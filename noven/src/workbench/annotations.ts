/**
 * [设计意图] 批注属于原图。目录移动不丢标记，同名替代品不能继承它。
 * 两个会话分别提交一条增删操作，项目队列内重读并核实原件，只提交本次变化。
 * 旧版只记路径，交给用户核对后取回，原始批注和图片保持原样。
 * @module noven-workbench/annotations
 */
import type { AnnotationChange, AnnotationDoc, AnnotationRecord, ImageAnnotations } from './types.ts'
import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  resolveAppHome, checkedDirectory, documentIdentity, ledgerDir, occupiedEntry, projectParts, readLedgerText,
  readProjectText, replaceProjectText, withProjectLock,
} from 'noven-ledger'
import { classifyWorkspaceFile } from 'noven-ledger/workspace-board'

/** The route rejects a payload with this; the message is shown to the user. */
export class AnnotationValidationError extends Error {}

/** Hard cap on one sidecar, so a runaway client cannot bloat the project. */
const MAX_ANNOTATIONS = 100

/**
 * Normalize a workspace-relative image path, or reject it.
 * @param path - the path as the client sent it.
 * @returns the normalized path, or undefined when it tries to escape.
 */
export function safeImageRel(path: string): string | undefined {
  if (path.length === 0 || path.length > 512 || path.includes('\0')) return undefined
  const normalized = path.replaceAll('\\', '/')
  if (normalized.startsWith('/') || /^[a-zA-Z]:/u.test(normalized)) return undefined
  const parts = normalized.split('/').filter(part => part.length > 0 && part !== '.')
  if (parts.length === 0 || parts.includes('..')) return undefined
  return parts.join('/')
}

/**
 * Load one image's sidecar.
 * @param projectRoot - the session workspace root.
 * @param imageRel - the image's workspace-relative path.
 * @returns the stored document, or undefined when none exists yet.
 */
export async function readAnnotations(projectRoot: string, imageRel: string): Promise<AnnotationDoc | undefined> {
  if (safeImageRel(imageRel) !== imageRel) return undefined
  const raw = await readLedgerText(projectRoot, 'annotations/' + imageRel + '.json')
  if (raw === null) return undefined
  return parseAnnotationDoc(JSON.parse(raw), imageRel)
}

async function imageFileId(root: string, image: string) {
  const parts = projectParts(image)
  const name = parts.pop()
  if (!name || classifyWorkspaceFile(name) !== 'image') throw new AnnotationValidationError('Expected an image')
  const dir = await checkedDirectory(root, parts)
  const identity = await documentIdentity(root, join(dir, name))
  if (!identity) throw occupiedEntry()
  return identity.id
}

async function notesPath(root: string, fileId: string, create: boolean) {
  const home = resolveAppHome()
  if (create) await mkdir(home, { recursive: true })
  const dir = await checkedDirectory(home, ['ledger', basename(await ledgerDir(root)), 'image-notes'], create)
  return join(dir, fileId + '.json')
}

async function currentImage(root: string, image: string) {
  const fileId = await imageFileId(root, image)
  const path = await notesPath(root, fileId, false).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  const raw = path ? await readProjectText(path) : null
  const annotations = raw === null ? [] : parseAnnotationDoc(JSON.parse(raw), image).annotations
  const previous = raw === null ? (await readAnnotations(root, image))?.annotations : undefined
  const state: ImageAnnotations = { fileId, annotations, ...(previous?.length ? { previous } : {}) }
  return { state, raw }
}

/** @returns An identified image's notes and any unconfirmed path-only record. */
export function imageAnnotations(root: string, image: string): Promise<ImageAnnotations> {
  return withProjectLock(root, async dir => (await currentImage(dir, image)).state)
}

/** Apply one action against the current file. Unknown or stale requests never replace a list. */
export function changeAnnotation(root: string, image: string, input: unknown): Promise<ImageAnnotations> {
  return withProjectLock(root, async dir => {
    const { state, raw } = await currentImage(dir, image)
    const operation = input as (AnnotationChange & { fileId: string }) | null
    if (operation?.fileId !== state.fileId) throw occupiedEntry()
    let next: readonly AnnotationRecord[]
    if (operation.kind === 'add') {
      const item = parseAnnotationDoc({ annotations: [operation.item] }, image).annotations[0]!
      const existing = state.annotations.find(row => row.id === item.id)
      if (existing && JSON.stringify(existing) === JSON.stringify(item)) return state
      next = [...state.annotations, item]
    }
    else if (operation.kind === 'remove') {
      next = state.annotations.filter(row => row.id !== operation.id)
      if (next.length === state.annotations.length) throw occupiedEntry()
    } else if (operation.kind === 'start' && state.previous) next = []
    else if (operation.kind === 'restore') {
      if (!state.previous || JSON.stringify(operation.previous) !== JSON.stringify(state.previous)) throw occupiedEntry()
      next = state.previous
    } else throw new AnnotationValidationError('Unknown annotation operation')
    if (state.previous && operation.kind !== 'restore' && operation.kind !== 'start') throw occupiedEntry()
    const doc = parseAnnotationDoc({ annotations: next }, image)
    const path = await notesPath(dir, state.fileId, true)
    if (await imageFileId(dir, image) !== state.fileId) throw occupiedEntry()
    await replaceProjectText(path, raw, JSON.stringify(doc, null, 2) + '\n')
    return { fileId: state.fileId, annotations: doc.annotations }
  })
}

/**
 * Validate an untrusted payload into a storable document.
 * @param raw - the parsed request body.
 * @param imageRel - the image path the query named; the document is keyed to it.
 * @returns the validated document.
 * @throws AnnotationValidationError when the payload is malformed.
 */
export function parseAnnotationDoc(raw: unknown, imageRel: string): AnnotationDoc {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AnnotationValidationError('body must be an object')
  }
  const list = (raw as Record<string, unknown>).annotations
  if (!Array.isArray(list)) throw new AnnotationValidationError('annotations must be an array')
  if (list.length > MAX_ANNOTATIONS) throw new AnnotationValidationError(`too many annotations (max ${String(MAX_ANNOTATIONS)})`)
  const seen = new Set<string>()
  const annotations = list.map((item): AnnotationRecord => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new AnnotationValidationError('each annotation must be an object')
    }
    const a = item as Record<string, unknown>
    const id = typeof a.id === 'string' ? a.id : ''
    if (id.length === 0 || id.length > 64 || seen.has(id)) {
      throw new AnnotationValidationError('annotation ids must be unique strings (max 64 chars)')
    }
    seen.add(id)
    const { x, y, w, h } = a
    if (![x, y, w, h].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) {
      throw new AnnotationValidationError('x/y/w/h must be fractions in [0,1]')
    }
    if ((w as number) <= 0 || (h as number) <= 0) {
      throw new AnnotationValidationError('w/h must be positive')
    }
    if (typeof a.text !== 'string') throw new AnnotationValidationError('Expected annotation text')
    const text = a.text
    if (text.length > 500) throw new AnnotationValidationError('text too long (max 500 chars)')
    const created = typeof a.created === 'number' && Number.isFinite(a.created) ? a.created : 0
    return { id, x: x as number, y: y as number, w: w as number, h: h as number, text, created }
  })
  return { version: 1, image: imageRel, annotations }
}
