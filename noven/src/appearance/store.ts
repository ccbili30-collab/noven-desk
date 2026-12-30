/**
 * Workspace scene persistence. One document owns one revision and one write
 * queue; asset statistics live in a sidecar so recording them never bumps the
 * scene revision a user edit is racing against.
 * @module noven-shell/appearance/store
 */
import { mkdir, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { ledgerDir, mediaLocator, readProjectText, replaceProjectText, withProjectLock } from 'noven-ledger'
import { AppearanceStoreError, readSceneSnapshot, sceneOwner } from 'noven-ledger/workspace'
import {
  resolveScene, sceneOverride,
  type AssetMetrics, type SceneDocument, type SceneSubject, type SceneView, type SceneSurface, type SceneTrack, type SessionScene,
} from './model.ts'

/** Thrown when a caller's expected revision no longer matches the document. */
export class AppearanceConflictError extends Error {
  constructor(readonly revision: number) {
    super(`appearance revision ${String(revision)} is stale`)
    this.name = 'AppearanceConflictError'
  }
}

async function metricsPath(root: string): Promise<string> {
  return join(await ledgerDir(root), 'appearance-metrics.json')
}

function parseMetrics(value: unknown): Record<string, AssetMetrics> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record['version'] !== 1 || record['assets'] === null || typeof record['assets'] !== 'object') return undefined
  const assets: Record<string, AssetMetrics> = {}
  for (const [key, entry] of Object.entries(record['assets'] as Record<string, unknown>)) {
    if (!Array.isArray(entry) || entry.length !== 64) return undefined
    if (!entry.every(cell => Number.isSafeInteger(cell) && cell >= 0 && cell <= 0xffffff)) return undefined
    assets[key] = { cells: entry as number[] }
  }
  return assets
}

async function sourceText(path: string): Promise<string | null> {
  try { return await readProjectText(path) }
  catch (error) { throw new AppearanceStoreError('appearance file cannot be read', { cause: error }) }
}

async function loadMetrics(root: string): Promise<Record<string, AssetMetrics>> {
  return metricsFrom(await sourceText(await metricsPath(root)))
}

function metricsFrom(raw: string | null): Record<string, AssetMetrics> {
  if (raw === null) return {}
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch (error: unknown) {
    throw new AppearanceStoreError('appearance metrics are not valid JSON', { cause: error })
  }
  const parsed = parseMetrics(value)
  if (parsed === undefined) throw new AppearanceStoreError('appearance metrics contain unsupported fields')
  return parsed
}

async function save(path: string, original: string | null, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await replaceProjectText(path, original, JSON.stringify(value, null, 2) + '\n')
}

async function viewOf(root: string, document: SceneDocument, subject: SceneSubject): Promise<SceneView> {
  const path = subject.tabPath
  const owner = path ? await sceneOwner(root, path) : undefined
  const own = owner && path ? sceneOverride(document, owner.key, path) : undefined
  // [设计意图] 只核对眼前房间和对话用到的素材。失联时保留原件的编号和设置，
  // 暂停显示或播放，等原件回来。不能因为旧地址来了同名替身而悄悄换曲。
  const find = mediaLocator(root)
  const lost = new Set<string>()
  async function locate(path: string, fileId?: string) {
    if (!fileId) return path
    const file = await find({ path, fileId })
    if (!file.unavailable) return file.path
    lost.add(path)
  }
  async function background(surface: SceneSurface): Promise<SceneSurface> {
    if (surface.kind !== 'image') return surface
    const path = await locate(surface.path, surface.fileId)
    return path ? { ...surface, path } : { kind: 'off' }
  }
  async function soundtrack(audio?: SceneTrack) {
    const path = audio && await locate(audio.path, audio.fileId)
    return audio && path ? { audio: { ...audio, path } } : {}
  }
  async function decoration(item: SessionScene) {
    const avatar = item.avatar && await locate(item.avatar, item.avatarFileId)
    return {
      ...(item.surface && { surface: await background(item.surface) }), ...await soundtrack(item.audio),
      ...(avatar && { avatar, ...(item.avatarFileId && { avatarFileId: item.avatarFileId }) }),
    }
  }
  const defaults = document.workspace
  const entrance = defaults.entrance && await locate(defaults.entrance, defaults.entranceFileId)
  const workspace = {
    frame: await background(defaults.frame), canvas: await background(defaults.canvas),
    conversation: await background(defaults.conversation), ...await soundtrack(defaults.audio),
    ...(entrance && { entrance, ...(defaults.entranceFileId && { entranceFileId: defaults.entranceFileId }) }),
  }
  const session = subject.sessionId && Object.hasOwn(document.sessions, subject.sessionId) ? document.sessions[subject.sessionId] : undefined
  const tabs = path && own ? { [path]: await decoration(own) } : {}
  const sessions = session && subject.sessionId ? { [subject.sessionId]: await decoration(session) } : {}
  const scene = resolveScene({ ...document, workspace, tabs, sessions }, subject, await loadMetrics(root))
  const unavailable = (path ? own : session)?.audio && scene.audio.from !== 'object'
  return {
    ...scene,
    ...(unavailable && { audio: { from: 'none' as const, track: null } }),
    ...(lost.size && { missingMedia: [...lost] }),
    ...(owner && { objectId: owner.id }),
    workspaceRoot: await realpath(root),
  }
}

/**
 * Read one resolved scene and its sparse overrides.
 * @param root - Project workspace root.
 * @param subject - Session and optional workspace-relative tab path.
 * @returns The resolved scene including stored asset statistics.
 */
export async function readScene(root: string, subject: SceneSubject): Promise<SceneView> {
  return viewOf(root, (await readSceneSnapshot(root)).document, subject)
}

/**
 * Apply one scene mutation with revision checking and serialized writes.
 * @param root - Project workspace root.
 * @param expectedRevision - Optimistic revision supplied by a user surface.
 * @param change - Pure document transition; undefined means no write.
 * @param subject - Session and tab whose resolved view is returned after the write.
 * @returns The persisted document and resolved scene.
 */
export async function updateScene(
  root: string,
  expectedRevision: number | undefined,
  change: (document: SceneDocument) => SceneDocument | undefined | Promise<SceneDocument | undefined>,
  subject: SceneSubject,
): Promise<SceneView> {
  return withProjectLock(root, async root => {
    const snapshot = await readSceneSnapshot(root)
    const current = snapshot.document
    if (expectedRevision !== undefined && expectedRevision !== current.revision) throw new AppearanceConflictError(current.revision)
    const next = await change(current)
    if (next === undefined || JSON.stringify(next) === JSON.stringify(current)) return viewOf(root, current, subject)
    let document: SceneDocument
    try { document = await snapshot.write(next) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new AppearanceConflictError(current.revision)
      throw error
    }
    return viewOf(root, document, subject)
  })
}

/**
 * Record one image's 8×8 average cells so readability survives restarts.
 * @param root - Project workspace root.
 * @param assetPath - Workspace-relative image path.
 * @param cells - Sixty-four packed `0xRRGGBB` averages.
 */
export async function saveAssetMetrics(root: string, assetPath: string, cells: readonly number[]): Promise<void> {
  await withProjectLock(root, async root => {
    const path = await metricsPath(root)
    const original = await sourceText(path)
    const assets: Record<string, number[]> = Object.create(null)
    for (const [key, metrics] of Object.entries(metricsFrom(original))) assets[key] = [...metrics.cells]
    assets[assetPath] = [...cells]
    await save(path, original, { version: 1, assets })
  })
}

/**
 * Read stored image statistics.
 * @param root - Project workspace root.
 * @returns Asset statistics keyed by workspace-relative path.
 */
export async function readAssetMetrics(root: string): Promise<Record<string, AssetMetrics>> {
  return loadMetrics(root)
}
