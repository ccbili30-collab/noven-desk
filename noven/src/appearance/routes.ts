import type { WorkHost } from 'noven-host'
/**
 * User-facing HTTP surface for the workspace scene. The browser reads the
 * resolved scene for a Session and tab, writes one layer or object, uploads
 * images and audio, and records image statistics measured in the page.
 * @module noven-shell/appearance/routes
 */
import { requestFields, requestProject } from 'noven-ledger'
import { notifySpatialReload } from 'noven-ledger/workspace'
import { AppearanceStoreError } from 'noven-ledger/workspace'
import { AppearanceConflictError } from './store.ts'
import {
  AppearanceInvalidError, MAX_UPLOAD_VIDEO_BYTES, applyScene, readAppearanceAsset, readAppearanceAudioAsset,
  readAppearanceVideoAsset, recordAssetMetrics, resetScene, saveAppearanceAsset, saveAppearanceAudioAsset,
  saveAppearanceVideoAsset, setVisual,
  audioChoice, layerOf, surfaceChoice, targetOf,
} from './service.ts'
import type { AppearanceViewMode, SceneView } from './model.ts'

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const MAX_BODY = 8 * 1024 * 1024
const MAX_AUDIO_BODY = 16 * 1024 * 1024

function failure(error: unknown): Response {
  if (error instanceof AppearanceConflictError) return Response.json({ error: error.message, revision: error.revision }, { status: 409, headers: JSON_HEADERS })
  if (error instanceof AppearanceInvalidError) return Response.json({ error: error.message }, { status: 400, headers: JSON_HEADERS })
  if (error instanceof AppearanceStoreError) return Response.json({ error: error.message }, { status: 500, headers: JSON_HEADERS })
  console.warn('noven-shell: appearance request failed:', error)
  return Response.json({ error: 'appearance request failed' }, { status: 500, headers: JSON_HEADERS })
}

function revision(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new AppearanceInvalidError('expectedRevision must be a non-negative integer')
  return value as number
}

function stringOf(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new AppearanceInvalidError(`${name} must be a string`)
  return value
}

async function rootFor(ctx: WorkHost, request: Request): Promise<{ root: string; sessionId?: string } | Response> {
  const url = new URL(request.url)
  const session = url.searchParams.get('session')
  const project = await requestProject(request, ctx)
  return project instanceof Response ? project : { root: project.root, ...(session && { sessionId: session }) }
}

function tabOf(request: Request): string | undefined {
  const file = new URL(request.url).searchParams.get('file')
  return file === null || file === '' ? undefined : file
}

async function read(request: Request, ctx: WorkHost): Promise<Response> {
  const resolved = await rootFor(ctx, request)
  if (resolved instanceof Response) return resolved
  const { readSceneView } = await import('./service.ts')
  const tabPath = tabOf(request)
  const view = await readSceneView(resolved.root, {
    ...(resolved.sessionId && { sessionId: resolved.sessionId }),
    ...(tabPath && { tabPath }),
  })
  return Response.json(view, { headers: JSON_HEADERS })
}

async function mutate(request: Request, ctx: WorkHost): Promise<Response> {
  const resolved = await rootFor(ctx, request)
  if (resolved instanceof Response) return resolved
  const raw = await requestFields(request)
  if (raw instanceof Response) return raw
  if (typeof raw['action'] !== 'string') {
    return Response.json({ error: 'invalid appearance action' }, { status: 400, headers: JSON_HEADERS })
  }
  const expectedRevision = revision(raw['expectedRevision'])
  const objectId = stringOf(raw['objectId'], 'objectId')
  const tabPath = stringOf(raw['file'], 'file')
  const subject = {
    ...(resolved.sessionId && { sessionId: resolved.sessionId }),
    ...(objectId !== undefined && { objectId }),
    ...(tabPath !== undefined && { tabPath }),
  }
  const committed = (view: SceneView) => {
    notifySpatialReload(ctx.root, resolved.root, 'appearance')
    return Response.json(view, { headers: JSON_HEADERS })
  }
  switch (raw['action']) {
    case 'surface': {
      const view = await applyScene(resolved.root, subject, {
        layer: layerOf(raw['layer']),
        target: targetOf(raw['target']),
        ...(raw['objectKey'] === undefined ? {} : { objectKey: String(raw['objectKey']) }),
        surface: raw['surface'] === null ? null : surfaceChoice(raw['surface']),
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
      })
      return committed(view)
    }
    case 'audio': {
      const audioTarget = raw['audioTarget']
      if (audioTarget !== 'workspace' && audioTarget !== 'tab' && audioTarget !== 'session') {
        throw new AppearanceInvalidError('audioTarget must be workspace, tab, or session')
      }
      const view = await applyScene(resolved.root, subject, {
        audioTarget,
        ...(raw['objectKey'] === undefined ? {} : { objectKey: String(raw['objectKey']) }),
        audio: raw['audio'] === null ? null : audioChoice(raw['audio']),
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
      })
      return committed(view)
    }
    case 'avatar': {
      const view = await applyScene(resolved.root, subject, {
        layer: 'conversation',
        target: 'object',
        avatar: raw['avatar'] === null ? null : { imagePath: String((raw['avatar'] as Record<string, unknown>)['imagePath'] ?? '') },
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
      })
      return committed(view)
    }
    case 'entrance': {
      const videoPath = raw['videoPath']
      if (videoPath !== null && typeof videoPath !== 'string') throw new AppearanceInvalidError('entrance needs a videoPath or null')
      const view = await applyScene(resolved.root, subject, {
        entrance: videoPath === null ? null : { videoPath },
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
      })
      return committed(view)
    }
    case 'visual': {
      const view = await setVisual(resolved.root, subject, {
        ...(raw['view'] === undefined ? {} : { view: raw['view'] as AppearanceViewMode }),
        ...(raw['visibility'] === undefined ? {} : { visibility: raw['visibility'] as number }),
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
      })
      return committed(view)
    }
    case 'reset': {
      return committed(await resetScene(resolved.root, subject, expectedRevision))
    }
    case 'metrics': {
      const path = stringOf(raw['path'], 'path')
      const cells = raw['cells']
      if (path === undefined || !Array.isArray(cells)) throw new AppearanceInvalidError('metrics need a path and cells')
      await recordAssetMetrics(resolved.root, path, cells as number[])
      return Response.json({ ok: true }, { headers: JSON_HEADERS })
    }
    default:
      return Response.json({ error: 'unsupported appearance action' }, { status: 400, headers: JSON_HEADERS })
  }
}

function mediaSelection(request: Request) {
  const query = new URL(request.url).searchParams
  return { path: query.get('path') ?? '', fileId: query.get('fileId') ?? undefined }
}

async function asset(request: Request, ctx: WorkHost): Promise<Response> {
  const resolved = await rootFor(ctx, request)
  if (resolved instanceof Response) return resolved
  if (request.method === 'POST') {
    const length = Number(request.headers.get('content-length') ?? '0')
    if (!Number.isFinite(length) || length > MAX_BODY) return Response.json({ error: 'asset exceeds 8 MiB' }, { status: 413, headers: JSON_HEADERS })
    const bytes = new Uint8Array(await request.arrayBuffer())
    if (bytes.byteLength > MAX_BODY) return Response.json({ error: 'asset exceeds 8 MiB' }, { status: 413, headers: JSON_HEADERS })
    const path = await saveAppearanceAsset(resolved.root, bytes)
    return Response.json({ path }, { headers: JSON_HEADERS })
  }
  const { path, fileId } = mediaSelection(request)
  const image = await readAppearanceAsset(resolved.root, path, fileId)
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(image.bytes), {
    headers: { 'content-type': image.type, 'cache-control': 'private, max-age=60' },
  })
}

async function audioAsset(request: Request, ctx: WorkHost): Promise<Response> {
  const resolved = await rootFor(ctx, request)
  if (resolved instanceof Response) return resolved
  if (request.method === 'POST') {
    const length = Number(request.headers.get('content-length') ?? '0')
    if (!Number.isFinite(length) || length > MAX_AUDIO_BODY) return Response.json({ error: 'audio exceeds 16 MiB' }, { status: 413, headers: JSON_HEADERS })
    const bytes = new Uint8Array(await request.arrayBuffer())
    if (bytes.byteLength > MAX_AUDIO_BODY) return Response.json({ error: 'audio exceeds 16 MiB' }, { status: 413, headers: JSON_HEADERS })
    const path = await saveAppearanceAudioAsset(resolved.root, bytes)
    return Response.json({ path }, { headers: JSON_HEADERS })
  }
  const { path, fileId } = mediaSelection(request)
  const audio = await readAppearanceAudioAsset(resolved.root, path, fileId)
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(audio.bytes), {
    headers: { 'content-type': audio.type, 'cache-control': 'private, max-age=60' },
  })
}

async function videoAsset(request: Request, ctx: WorkHost): Promise<Response> {
  const resolved = await rootFor(ctx, request)
  if (resolved instanceof Response) return resolved
  if (request.method === 'POST') {
    const length = Number(request.headers.get('content-length') ?? '0')
    if (!Number.isFinite(length) || length > MAX_UPLOAD_VIDEO_BYTES) {
      return Response.json({ error: 'entrance film exceeds 64 MiB' }, { status: 413, headers: JSON_HEADERS })
    }
    const bytes = new Uint8Array(await request.arrayBuffer())
    if (bytes.byteLength > MAX_UPLOAD_VIDEO_BYTES) {
      return Response.json({ error: 'entrance film exceeds 64 MiB' }, { status: 413, headers: JSON_HEADERS })
    }
    const path = await saveAppearanceVideoAsset(resolved.root, bytes)
    return Response.json({ path }, { headers: JSON_HEADERS })
  }
  const { path, fileId } = mediaSelection(request)
  const head = request.method === 'HEAD'
  const slice = await readAppearanceVideoAsset(resolved.root, path, request.headers.get('range'), head, fileId)
  return new Response(head ? null : new Uint8Array(slice.bytes), {
    status: slice.status,
    headers: { ...slice.headers, 'content-type': slice.type, 'cache-control': 'private, max-age=60' },
  })
}

/** Read or change the current project's visual and audio layers. */
export async function serveAppearance(request: Request, ctx: WorkHost): Promise<Response> {
  const path = new URL(request.url).pathname
  try {
    if (path.endsWith('/asset')) return await asset(request, ctx)
    if (path.endsWith('/audio-asset')) return await audioAsset(request, ctx)
    if (path.endsWith('/video-asset')) return await videoAsset(request, ctx)
    return request.method === 'GET' ? await read(request, ctx) : await mutate(request, ctx)
  } catch (error) { return failure(error) }
}
