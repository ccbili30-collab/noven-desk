/** Transport for document views and image annotations. */
import { workspaceHtmlFrameUrl, documentQuery } from 'noven-ledger/document-client'
import { classifyWorkspaceFile } from 'noven-ledger/workspace-board'
import type { DocumentOwner } from 'noven-ledger/document-client'
type RemoteResult<T> = { ok: true; value: T } | { ok: false; error: Error }
import type { AnnotationChange, FrameSelection, ImageAnnotations } from '../types.ts'

export function isImageName(name: string): boolean {
  return classifyWorkspaceFile(name) === 'image'
}

/** The face the body drives the gallery with. */
export interface WorkbenchApi {
  /** Load one image's annotation sidecar; absent reads as an empty document. */
  readonly loadAnnotations: (owner: DocumentOwner, imageRel: string) => Promise<RemoteResult<ImageAnnotations>>
  /** The host returns the merged list for this exact file. */
  readonly changeAnnotation: (owner: DocumentOwner, imageRel: string, fileId: string, operation: AnnotationChange) => Promise<RemoteResult<ImageAnnotations>>

}

/** @returns The verified view path. Legacy names require explicit confirmation before use. */
export function frameUrl(owner: DocumentOwner, view: FrameSelection): string {
  const url = new URL(workspaceHtmlFrameUrl(owner, view.frame, { fileId: view.frameId }), document.baseURI)
  url.searchParams.set('src', view.source)
  if (view.sourceId) url.searchParams.set('sourceId', view.sourceId)
  else url.searchParams.set('confirm', '1')
  return url.href
}

/**
 * Probe a frame URL before its iframe mounts. A missing route, a moved or
 * deleted file, and a `frame-ancestors` policy that refuses this origin would
 * each render a bare error in the frame. Use the exact admitted address on
 * success so a later GET cannot silently select a replacement.
 * @param url Requested pair.
 * @param signal Cancellation on stop, retry or change of selection.
 * @returns The admitted preview address for this run.
 */
export async function probeFrame(url: string, signal: AbortSignal): Promise<string | undefined> {
  const response = await fetch(url, { method: 'HEAD', signal }).catch(() => undefined)
  if (!response?.ok || !response.redirected) return
  const csp = response.headers.get('content-security-policy') ?? ''
  const ancestors = /frame-ancestors\s+([^;]+)/u.exec(csp)?.[1]
  if (ancestors?.split(/\s+/u).includes(location.origin)) return response.url
}

/** @returns The gallery's browser transport, shared across sessions. */
export function createWorkbenchApi(): WorkbenchApi {
  return {
    async loadAnnotations(owner, imageRel) {
      const response = await fetch(annotationUrl(owner, imageRel), { method: 'GET' })
      if (!response.ok) return httpFailure(response)
      return { ok: true, value: await response.json() as ImageAnnotations }
    },
    async changeAnnotation(owner, imageRel, fileId, operation) {
      const response = await fetch(annotationUrl(owner, imageRel), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...operation, fileId }),
      })
      if (!response.ok) return httpFailure(response)
      return { ok: true, value: await response.json() as ImageAnnotations }
    },
  }
}

/** The annotation route's failure, as a Remote failure value. */
async function httpFailure(response: Response): Promise<{ ok: false; error: Error }> {
  const message = (await response.text().catch(() => response.statusText)).slice(0, 300)
  const error = new Error(message || response.statusText)
  return { ok: false, error }
}

/** Same-origin route URL; the browser's auth cookie rides the request. */
function annotationUrl(owner: DocumentOwner, imageRel: string): string {
  const params = documentQuery(owner)
  params.set('image', imageRel)
  return new URL(`api/noven-annotations?${params.toString()}`, document.baseURI).href
}
