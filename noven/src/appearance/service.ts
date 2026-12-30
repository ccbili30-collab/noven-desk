/**
 * Scene operations shared by the user HTTP surface and the model tools.
 *
 * Every write addresses one layer and one scope: the workspace default, a tab,
 * or the current Session. Paths are fenced here, so neither caller can reach
 * outside the project or write a Session that is not the caller's own.
 * @module noven-shell/appearance/service
 */
import { projectMediaPaths, readMediaRange, storeProjectMedia, withProjectMedia } from 'noven-ledger'
import type { WorkspaceFile } from 'noven-ledger/workspace-model'
import { sceneOwner } from 'noven-ledger/workspace'
import { AppearanceConflictError } from './store.ts'
import type { FileHandle } from 'node:fs/promises'
import { extname } from 'node:path'
import type {
  AppearanceViewMode, SceneLayer, SceneSurface, SceneTrack, SceneView,
} from './model.ts'
import { emptySceneDocument, parseSurface, parseTrack, type SceneSubject } from './model.ts'
import { readAssetMetrics, readScene, saveAssetMetrics, updateScene } from './store.ts'

/** Where one write lands. */
export type SceneTarget = 'workspace' | 'object'

/** The object a subject reads; tabs are workspace-relative file paths. */
export interface SceneRef extends SceneSubject {
  readonly objectId?: string
}

/** One scene mutation; at least one of surface, audio, avatar, or entrance must be present. */
export interface ScenePatch {
  readonly layer?: SceneLayer
  readonly target?: SceneTarget
  readonly objectKey?: string
  readonly surface?: SceneSurface | null
  readonly audioTarget?: 'workspace' | 'tab' | 'session'
  readonly audio?: SceneTrack | null
  readonly avatar?: { readonly imagePath: string } | null
  /** Workspace entrance film; null removes it. */
  readonly entrance?: { readonly videoPath: string } | null
  readonly expectedRevision?: number
}

/** Global visual-state patch. */
export interface VisualPatch {
  readonly view?: AppearanceViewMode
  readonly visibility?: number
  readonly expectedRevision?: number
}

/** Project asset paths a tool may offer, plus whether the list was capped. */
export interface AppearanceAssetListing {
  readonly paths: readonly string[]
  readonly total: number
  readonly truncated: boolean
}

/** A rejected scene request. */
export class AppearanceInvalidError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AppearanceInvalidError'
  }
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg'])
const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.mov', '.webm'])
const MAX_ASSET_BYTES = 8 * 1024 * 1024
const MAX_AUDIO_BYTES = 16 * 1024 * 1024
/** Largest entrance film the browser is willing to read in one response. */
const MAX_VIDEO_BYTES = 512 * 1024 * 1024
/** Largest entrance film one upload request may carry. */
export const MAX_UPLOAD_VIDEO_BYTES = 64 * 1024 * 1024
const MAX_LISTED_MEDIA = 200

function audioMediaFor(bytes: Uint8Array): { readonly ext: string; readonly type: string } | undefined {
  if (bytes.length > 3 && String.fromCharCode(...bytes.slice(0, 3)) === 'ID3') return { ext: '.mp3', type: 'audio/mpeg' }
  if (bytes.length > 2 && bytes[0] === 0xff && bytes[1] !== undefined && (bytes[1] & 0xe0) === 0xe0) return { ext: '.mp3', type: 'audio/mpeg' }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WAVE') return { ext: '.wav', type: 'audio/wav' }
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === 'OggS') return { ext: '.ogg', type: 'audio/ogg' }
  return undefined
}

function mediaFor(bytes: Uint8Array): { readonly ext: string; readonly type: string } | undefined {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { ext: '.png', type: 'image/png' }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: '.jpg', type: 'image/jpeg' }
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return { ext: '.webp', type: 'image/webp' }
  if (bytes.length > 6 && String.fromCharCode(...bytes.slice(0, 4)) === 'GIF8') return { ext: '.gif', type: 'image/gif' }
  return undefined
}

/**
 * Identify one supported video container from its leading bytes.
 * @param bytes - At least the first sixteen bytes of the file.
 * @returns The stored extension and media type, or undefined for other files.
 */
export function videoMediaFor(bytes: Uint8Array): { readonly ext: string; readonly type: string } | undefined {
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp') {
    const brand = String.fromCharCode(...bytes.slice(8, 12))
    return brand === 'qt  ' ? { ext: '.mov', type: 'video/quicktime' } : { ext: '.mp4', type: 'video/mp4' }
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { ext: '.webm', type: 'video/webm' }
  }
  return undefined
}

const assetKinds = {
  image: { extensions: IMAGE_EXTENSIONS, identify: mediaFor, limit: Infinity, invalid: 'not a supported image' },
  audio: { extensions: AUDIO_EXTENSIONS, identify: audioMediaFor, limit: MAX_AUDIO_BYTES, invalid: 'not supported audio' },
  video: { extensions: VIDEO_EXTENSIONS, identify: videoMediaFor, limit: MAX_VIDEO_BYTES, invalid: 'not a supported video' },
}

// [设计意图] 选择、读取和播放用同一份项目文件。列出音乐和影片只读开头的格式信息，
// 不预先加载整个作品。不允许用同名替换、链接或其他项目的目录代替选中的素材。
async function projectAsset<T>(root: string, value: string, kind: keyof typeof assetKinds,
  read: (handle: FileHandle, size: number, type: string, file: WorkspaceFile) => Promise<T>, expected?: string) {
  const clean = value.replaceAll('\\', '/')
  const spec = assetKinds[kind]
  if (!clean || clean.includes('\0') || clean.split('/').includes('..') || /^[A-Za-z]:\//u.test(clean)) {
    throw new AppearanceInvalidError('path must stay inside the workspace')
  }
  if (!spec.extensions.has(extname(clean).toLowerCase())) throw new AppearanceInvalidError('file is ' + spec.invalid)
  return withProjectMedia(root, clean, async (handle, size, file) => {
    if (expected !== undefined && expected !== file.fileId) throw new AppearanceInvalidError('selected media has changed')
    if (!size || size > spec.limit) throw new AppearanceInvalidError('file size is invalid for ' + kind)
    const header = Buffer.alloc(16)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    const media = spec.identify(header.subarray(0, bytesRead))
    if (!media) throw new AppearanceInvalidError('file bytes are ' + spec.invalid)
    return read(handle, size, media.type, file)
  }).catch(error => {
    if (error instanceof AppearanceInvalidError) throw error
    throw new AppearanceInvalidError('file is unavailable in this project')
  })
}

function projectSelection(root: string, value: string, kind: keyof typeof assetKinds) {
  return projectAsset(root, value, kind, (_handle, _size, _type, file) => Promise.resolve(file))
}

async function listMedia(root: string, files: readonly string[], kind: 'audio' | 'video'): Promise<AppearanceAssetListing> {
  const candidates = files.filter(path => assetKinds[kind].extensions.has(extname(path).toLowerCase())).sort()
  const paths: string[] = []
  let total = 0
  for (const candidate of candidates) {
    if (!await projectSelection(root, candidate, kind).catch(() => undefined)) continue
    if (paths.length < MAX_LISTED_MEDIA) paths.push(candidate)
    total++
  }
  return { paths, total, truncated: total > paths.length }
}

// [设计意图] 界面和管家只负责把字段交到这里。输入、保存和重开共用一份约束。
// 不认识的组合不能先报告成功，再让下次打开整间房时失败。
function choice(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppearanceInvalidError('expected an object')
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined))
}

/** Convert the image selector to the same background a room can reopen. */
export function surfaceChoice(value: unknown): SceneSurface {
  const { imagePath, ...fields } = choice(value)
  const surface = !Object.hasOwn(fields, 'fileId') && !Object.hasOwn(fields, 'path') && parseSurface(imagePath === undefined ? fields : { ...fields, path: imagePath })
  if (!surface) throw new AppearanceInvalidError('choose an image with valid effects, or builtin/off without image settings')
  return surface
}

/** Resolve the soundtrack selector and reject malformed playback settings. */
export function audioChoice(value: unknown): SceneTrack {
  const { audioPath, ...fields } = choice(value)
  const track = !Object.hasOwn(fields, 'kind') && !Object.hasOwn(fields, 'fileId') && !Object.hasOwn(fields, 'path')
    && parseTrack({ ...fields, kind: 'asset', path: audioPath })
  if (!track) throw new AppearanceInvalidError('audio needs a path, optional volume from 0 to 1 and a boolean loop setting')
  return track
}

/** Choose exactly one layer to change. */
export function layerOf(value: unknown): SceneLayer {
  if (value !== 'frame' && value !== 'canvas' && value !== 'conversation') throw new AppearanceInvalidError('layer must be frame, canvas, or conversation')
  return value
}

/** Only an omitted target selects the default project layer. */
export function targetOf(value: unknown): SceneTarget {
  if (value === undefined) return 'workspace'
  if (value !== 'workspace' && value !== 'object') throw new AppearanceInvalidError('target must be workspace or object')
  return value
}

function withoutKey<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const next = { ...value } as Partial<T>
  delete next[key]
  return next as Omit<T, K>
}

function objectKeyFor(layer: SceneLayer, target: SceneTarget, key: string | undefined): string | undefined {
  if (target === 'workspace') {
    if (key !== undefined) throw new AppearanceInvalidError('workspace target takes no object key')
    return undefined
  }
  if (key === undefined || key === '') throw new AppearanceInvalidError('object target requires a tab path or session id')
  if (layer === 'frame') throw new AppearanceInvalidError('the frame has no object override')
  return key
}

/**
 * Apply one scene mutation: one surface, one audio binding, or one avatar.
 * @param root - Project workspace root.
 * @param subject - Session and tab whose resolved view is returned.
 * @param patch - Layer, target, and the fields to set or clear.
 * @param authorize Recheck the agent after waiting for the scene writer.
 * @returns The persisted resolved scene.
 */
export async function applyScene(root: string, subject: SceneRef, patch: ScenePatch, authorize?: () => void): Promise<SceneView> {
  if (patch.surface === undefined && patch.audio === undefined && patch.avatar === undefined && patch.entrance === undefined) {
    throw new AppearanceInvalidError('scene patch needs a surface, audio, avatar, or entrance')
  }
  let objectKey: string | undefined
  if (patch.surface !== undefined) {
    if (patch.layer === undefined) throw new AppearanceInvalidError('surface patch requires a layer')
    if (patch.layer === 'frame' && patch.target === 'object') throw new AppearanceInvalidError('the frame has no object override')
    objectKey = objectKeyFor(patch.layer, patch.target ?? 'workspace', patch.objectKey)
  }
  const layer = patch.layer
  if (layer === 'conversation' && objectKey !== undefined && objectKey !== subject.sessionId) {
    throw new AppearanceInvalidError('only the current Session can be written')
  }
  const surface = patch.surface?.kind === 'image'
    ? { ...patch.surface, ...await projectSelection(root, patch.surface.path, 'image') }
    : patch.surface
  const audio = patch.audio ? { ...patch.audio, ...await projectSelection(root, patch.audio.path, 'audio') } : patch.audio
  const avatar = patch.avatar ? await projectSelection(root, patch.avatar.imagePath, 'image') : patch.avatar
  const entrance = patch.entrance ? await projectSelection(root, patch.entrance.videoPath, 'video') : patch.entrance
  if (audio !== undefined && !patch.audioTarget) throw new AppearanceInvalidError('audio needs a target')
  if (patch.audioTarget === 'tab') {
    if (layer !== undefined && layer !== 'canvas') throw new AppearanceInvalidError('tab audio belongs to the canvas layer')
    objectKey = objectKey ?? objectKeyFor('canvas', 'object', patch.objectKey)
  }
  if (patch.audioTarget === 'session') {
    objectKey = objectKey ?? patch.objectKey ?? subject.sessionId
    if (!subject.sessionId || objectKey !== subject.sessionId) throw new AppearanceInvalidError('only the current Session can be written')
  }
  if (avatar !== undefined) {
    if (patch.layer !== 'conversation' || patch.target !== 'object') throw new AppearanceInvalidError('only a Session carries an avatar')
    objectKey = objectKey ?? patch.objectKey ?? subject.sessionId
    if (!subject.sessionId || objectKey !== subject.sessionId) throw new AppearanceInvalidError('only the current Session can be written')
  }
  const canvasKey = (patch.target === 'object' && layer === 'canvas') || patch.audioTarget === 'tab'
  const path = canvasKey ? objectKey : undefined
  const original = path && await sceneOwner(root, path)
  if (canvasKey && !original) throw new AppearanceInvalidError('expected an existing file or declared room')
  return updateScene(root, patch.expectedRevision, async document => {
    let next = document
    if (original && path) {
      if (original.id !== (await sceneOwner(root, path))?.id ||
          (subject.objectId && (subject.tabPath !== path || subject.objectId !== original.id))) {
        throw new AppearanceConflictError(document.revision)
      }
      objectKey = original.key
      const legacy = Object.hasOwn(document.tabs, path) ? document.tabs[path] : undefined
      if (legacy && original.key !== path) {
        const tabs = { ...document.tabs, [original.key]: document.tabs[original.key] ?? legacy }
        delete tabs[path]
        next = { ...document, tabs }
      }
    }
    authorize?.()
    if (layer !== undefined && surface !== undefined) {
      if ((patch.target ?? 'workspace') === 'workspace') {
        next = { ...next, workspace: { ...next.workspace, [layer]: surface ?? { kind: 'builtin' } } }
      } else if (layer === 'canvas' && objectKey !== undefined) {
        const tabs = { ...next.tabs }
        const entry = { ...(tabs[objectKey] ?? {}) }
        const merged = surface === null ? withoutKey(entry, 'surface') : { ...entry, surface }
        if (Object.keys(merged).length === 0) delete tabs[objectKey]
        else tabs[objectKey] = merged
        next = { ...next, tabs }
      } else if (layer === 'conversation' && objectKey !== undefined) {
        const sessions = { ...next.sessions }
        const entry = { ...(sessions[objectKey] ?? {}) }
        const merged = surface === null ? withoutKey(entry, 'surface') : { ...entry, surface }
        if (Object.keys(merged).length === 0) delete sessions[objectKey]
        else sessions[objectKey] = merged
        next = { ...next, sessions }
      }
    }
    if (audio !== undefined) {
      if (patch.audioTarget === 'workspace') {
        next = { ...next, workspace: audio === null ? withoutKey(next.workspace, 'audio') : { ...next.workspace, audio } }
      } else if (patch.audioTarget === 'tab' && objectKey !== undefined) {
        const tabs = { ...next.tabs }
        const entry = { ...(tabs[objectKey] ?? {}) }
        const merged = audio === null ? withoutKey(entry, 'audio') : { ...entry, audio }
        if (Object.keys(merged).length === 0) delete tabs[objectKey]
        else tabs[objectKey] = merged
        next = { ...next, tabs }
      } else if (patch.audioTarget === 'session' && objectKey !== undefined) {
        const sessions = { ...next.sessions }
        const entry = { ...(sessions[objectKey] ?? {}) }
        const merged = audio === null ? withoutKey(entry, 'audio') : { ...entry, audio }
        if (Object.keys(merged).length === 0) delete sessions[objectKey]
        else sessions[objectKey] = merged
        next = { ...next, sessions }
      }
    }
    if (avatar !== undefined && objectKey !== undefined) {
      const sessions = { ...next.sessions }
      const entry = { ...(sessions[objectKey] ?? {}) }
      const base = withoutKey(withoutKey(entry, 'avatar'), 'avatarFileId')
      const merged = avatar === null ? base : { ...base, avatar: avatar.path, ...(avatar.fileId && { avatarFileId: avatar.fileId }) }
      if (Object.keys(merged).length === 0) delete sessions[objectKey]
      else sessions[objectKey] = merged
      next = { ...next, sessions }
    }
    if (entrance !== undefined) {
      const base = withoutKey(withoutKey(next.workspace, 'entrance'), 'entranceFileId')
      next = {
        ...next,
        workspace: entrance === null ? base : { ...base, entrance: entrance.path, ...(entrance.fileId && { entranceFileId: entrance.fileId }) },
      }
    }
    return next
  }, subject)
}

/**
 * Patch the one global visual state shared by every layer.
 * @param root - Project workspace root.
 * @param subject - Session and tab whose resolved view is returned.
 * @param patch - View, visibility, and expected revision.
 * @returns The persisted resolved scene.
 */
export async function setVisual(root: string, subject: SceneRef, patch: VisualPatch): Promise<SceneView> {
  const { view, visibility } = patch
  if (view === undefined && visibility === undefined) throw new AppearanceInvalidError('visual patch needs a view or visibility')
  if (view !== undefined && view !== 'light' && view !== 'dark') throw new AppearanceInvalidError('view must be light or dark')
  if (visibility !== undefined && (typeof visibility !== 'number' || !Number.isFinite(visibility) || visibility < 0 || visibility > 1)) {
    throw new AppearanceInvalidError('visibility must be between 0 and 1')
  }
  return updateScene(root, patch.expectedRevision, document => ({
    ...document,
    visual: {
      view: view ?? document.visual.view,
      visibility: visibility ?? document.visual.visibility,
    },
  }), subject)
}

/**
 * Clear every override and return the workspace to built-in presentation.
 * @param root - Project workspace root.
 * @param subject - Session and tab whose resolved view is returned.
 * @param expectedRevision - Optional optimistic revision.
 * @returns The persisted resolved scene.
 */
export async function resetScene(root: string, subject: SceneRef, expectedRevision?: number): Promise<SceneView> {
  return updateScene(root, expectedRevision, emptySceneDocument, subject)
}

/**
 * Read one resolved scene.
 * @param root - Project workspace root.
 * @param subject - Session and optional tab path.
 * @returns The resolved scene.
 */
export async function readSceneView(root: string, subject: SceneRef): Promise<SceneView> {
  return readScene(root, subject)
}

/**
 * Look up both types of room media in one project inventory.
 * @param root Authorized project.
 * @returns Playable files, capped for a bounded tool response.
 */
export async function listAppearanceMedia(root: string) {
  const files = await projectMediaPaths(root)
  const [audio, video] = await Promise.all([listMedia(root, files, 'audio'), listMedia(root, files, 'video')])
  return { audio, video }
}

/**
 * Read one project image for the browser.
 * @param root - Project workspace root.
 * @param path - Workspace-relative image path.
 * @param fileId Original file selected by the user, when available.
 * @returns The bytes and media type.
 */
export function readAppearanceAsset(root: string, path: string, fileId?: string): Promise<{ readonly bytes: Buffer; readonly type: string }> {
  return projectAsset(root, path, 'image', async (handle, _size, type) => ({ bytes: await handle.readFile(), type }), fileId)
}

/**
 * Store one uploaded image with the project's media.
 * @param root - Project workspace root.
 * @param bytes - Uploaded image bytes.
 * @returns The workspace-relative stored path.
 */
export async function saveAppearanceAsset(root: string, bytes: Uint8Array): Promise<string> {
  const media = bytes.byteLength <= MAX_ASSET_BYTES ? mediaFor(bytes) : undefined
  if (media === undefined) throw new AppearanceInvalidError('asset must be a supported image under 8 MiB')
  return (await storeProjectMedia(root, media.ext, bytes)).path
}

/**
 * Read one project audio asset for the browser.
 * @param root - Project workspace root.
 * @param path - Workspace-relative audio path.
 * @param fileId Original file selected by the user, when available.
 * @returns The bytes and media type.
 */
export function readAppearanceAudioAsset(root: string, path: string, fileId?: string): Promise<{ readonly bytes: Buffer; readonly type: string }> {
  return projectAsset(root, path, 'audio', async (handle, _size, type) => ({ bytes: await handle.readFile(), type }), fileId)
}

/**
 * Store one uploaded audio file with the project's media.
 * @param root - Project workspace root.
 * @param bytes - Uploaded audio bytes.
 * @returns The workspace-relative stored path.
 */
export async function saveAppearanceAudioAsset(root: string, bytes: Uint8Array): Promise<string> {
  const media = bytes.byteLength <= MAX_AUDIO_BYTES && bytes.byteLength > 0 ? audioMediaFor(bytes) : undefined
  if (media === undefined) throw new AppearanceInvalidError('audio must be MP3, WAV, or Ogg under 16 MiB')
  return (await storeProjectMedia(root, media.ext, bytes)).path
}

/**
 * @param root Project owning the selected entrance video.
 * @param path Workspace path selected for the room.
 * @param range Player request, including open and suffix ranges.
 * @param headOnly Skip the payload for metadata requests.
 * @param fileId Original file selected by the user, when available.
 * @returns A checked video response for the requested part of the same open file.
 */
export function readAppearanceVideoAsset(root: string, path: string, range: string | null, headOnly = false, fileId?: string) {
  return projectAsset(root, path, 'video', async (handle, size, type) =>
    ({ ...await readMediaRange(handle, size, range, headOnly), type }), fileId)
}

/**
 * Store one uploaded entrance film with the project's media.
 * @param root - Project workspace root.
 * @param bytes - Uploaded video bytes.
 * @returns The workspace-relative stored path.
 */
export async function saveAppearanceVideoAsset(root: string, bytes: Uint8Array): Promise<string> {
  const media = bytes.byteLength <= MAX_UPLOAD_VIDEO_BYTES && bytes.byteLength > 0 ? videoMediaFor(bytes.slice(0, 16)) : undefined
  if (media === undefined) throw new AppearanceInvalidError('entrance film must be MP4, MOV, M4V, or WebM under 64 MiB')
  return (await storeProjectMedia(root, media.ext, bytes)).path
}

/**
 * Record one image's average cells reported by the browser.
 * @param root - Project workspace root.
 * @param path - Workspace-relative image path.
 * @param cells - Sixty-four packed averages.
 */
export async function recordAssetMetrics(root: string, path: string, cells: readonly number[]): Promise<void> {
  if (cells.length !== 64 || !cells.every(cell => Number.isSafeInteger(cell) && cell >= 0 && cell <= 0xffffff)) {
    throw new AppearanceInvalidError('asset metrics need 64 packed colours')
  }
  const { path: canonical } = await projectSelection(root, path, 'image')
  await saveAssetMetrics(root, canonical, cells)
}

export { readAssetMetrics }
