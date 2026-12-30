/**
 * Project Image Store (`spatial-media.ts`, client side).
 *
 * One place for turning an in-page image (a data URL) into a real file under the
 * project's `.noven/media/`, so that only a short URL is ever written into layout
 * or theme metadata. A full image stored inline would be truncated by the server.
 * @module noven-shell/client/canvas/spatial-media
 */

/** Upload one image; resolves to its project URL, or null when the server refuses it. */
export async function storeProjectImage(projectRoot: string, dataUrl: string): Promise<string | null> {
  const uploaded = await fetch('api/noven-spatial/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectDir: projectRoot, dataUrl }),
  }).then(r => (r.ok ? r.json() : null)).catch(() => null) as { url?: string } | null
  return typeof uploaded?.url === 'string' ? uploaded.url : null
}

/**
 * Display installed art and moved project images without rewriting the stored comparison value.
 * @param value Image reference saved on a theme, sticker or desk.
 * @param projectRoot Current project directory, even if the address was saved before a move.
 * @returns Address for this window or the empty string when the image was cleared.
 */
export function projectArt(value: unknown, projectRoot?: string): string {
  if (!value || typeof value !== 'string' || value === '__none__') return ''
  if (value.startsWith('/api/noven-assets?')) return value.slice(1)
  if (!/^\/?api\/noven-spatial\/media\?/u.test(value)) return value
  const media = new URL(value.replace(/^\//u, ''), document.baseURI)
  if (projectRoot && media.searchParams.has('file')) media.searchParams.set('projectDir', projectRoot)
  return 'api/noven-spatial/media' + media.search
}

/** @returns A local portrait for the sidebar. Project metadata must not trigger off-site requests. */
export function localPortrait(value: unknown, projectRoot?: string): string | undefined {
  const image = projectArt(value, projectRoot)
  if (/^api\/noven-(?:spatial\/media|assets)\?/u.test(image) || /^\/(?![/\\])/u.test(image) || /^data:image\//iu.test(image)) return image
}
