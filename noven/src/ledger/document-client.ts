/** Browser-safe document transport. No access to the host ledger or file system. */
import type { DocumentChange, DocumentOwner } from 'noven-protocol'
export type { DocumentChange, DocumentOwner } from 'noven-protocol'

/** Project operations carry their own root. A legacy conversation address remains explicit. */
export function documentQuery(owner: DocumentOwner): URLSearchParams {
  if (typeof owner === 'string') return new URLSearchParams({ session: owner })
  const query = new URLSearchParams({ root: owner.root })
  if (owner.sessionId !== undefined) query.set('session', owner.sessionId)
  return query
}

/**
 * Read complete text or submit an edit using the same project, path and exact baseline.
 * @param baseURI Browser document base.
 * @param owner Mounted project or a conversation-bound document.
 * @param path Project-relative path.
 * @param change Omit to read. A null base only allows creating a missing document.
 * @param signal Optional cancellation of a pending read or provisional placement.
 * @returns The host response, with 204 for absent optional state, 404 for a missing work and 409 for concurrent changes.
 */
export function requestProjectDocument(baseURI: string, owner: DocumentOwner, path: string, change?: DocumentChange, signal?: AbortSignal): Promise<Response> {
  const query = documentQuery(owner)
  query.set('path', path)
  const url = new URL('api/noven-doc?' + query.toString(), baseURI).href
  if (!change) return fetch(url, { signal: signal ?? null })
  return fetch(url, {
    method: 'POST',
    signal: signal ?? null,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...change, ...Object.fromEntries(query) }),
  })
}

/**
 * One media address for a project, shared by project documents, gallery and presentations.
 * @param owner Mounted project or a conversation-bound request.
 * @param path Decoded workspace path, optionally relative to the given directory.
 * @param options Source for a presentation or folder for a relative reference.
 * @returns A same-origin URL. The host resolves the path and checks its project boundary.
 */
export function workspaceFrameUrl(owner: DocumentOwner, path: string, options: { base?: string | undefined; fileId?: string | undefined } = {}): string {
  const params = documentQuery(owner)
  params.set('path', path)
  if (options.base) params.set('base', options.base)
  if (options.fileId) params.set('fileId', options.fileId)
  return 'api/noven-frame?' + params.toString()
}

/** Route prefix for a preview and its project-relative assets. */
export const FRAME_FS_PREFIX = '/api/noven-frame-fs'

/**
 * Build a preview address scoped to a project and its selected original.
 * @param owner Mounted project or originating conversation.
 * @param path Project-relative path to the selected entry.
 * @param options Identity and playback settings for this preview.
 * @returns A path-based URL so sibling assets retain their normal relative paths.
 */
export function workspaceHtmlFrameUrl(owner: DocumentOwner, path: string, options: { fileId?: string | undefined; live?: boolean } = {}): string {
  const clean = path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')
  const query = typeof owner === 'string' ? new URLSearchParams() : documentQuery(owner)
  const entry = typeof owner === 'string' ? encodeURIComponent(owner) : '~project'
  if (options.live) query.set('noven-live', '1')
  if (options.fileId) query.set('fileId', options.fileId)
  return FRAME_FS_PREFIX.slice(1) + '/' + entry + '/' + clean + (query.size ? '?' + query : '')
}

/**
 * Resolve a local Markdown image against its document. Decode the authored path once,
 * before encoding the transport query. Keep links and stored document bytes intact.
 * @param file The open document, independent of the application's current folder.
 * @param url Image destination stored in the authored Markdown.
 * @returns The media route or the original non-project URL.
 */
export function documentMediaUrl(file: { session: DocumentOwner; path: string }, url: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return url
  const authored = url.split(/[?#]/u, 1)[0] ?? ''
  let path: string
  try { path = decodeURIComponent(authored) }
  catch { path = authored }
  const base = file.path.split('/').slice(0, -1).join('/')
  return workspaceFrameUrl(file.session, path, { base })
}
