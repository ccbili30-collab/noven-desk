import {
  AnnotationValidationError,
  changeAnnotation,
  imageAnnotations,
  safeImageRel,
} from './annotations.ts'
import { requestFields, requestProject } from 'noven-ledger'
import type { WorkHost } from 'noven-host'

export const name = 'noven-workbench'
export const inject = ['connection', 'workspaceRegistry']

/** One response per annotation request, JSON everywhere, never cached. */
const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
}

/** Hard cap on one annotation write, matching the document-size validation. */
const MAX_BODY_BYTES = 256 * 1024

/**
 * Serve one image's annotation sidecar: GET reads it, POST applies a single change.
 *
 * The connection service authenticates before this handler runs (same fence
 * as `/api/file`); the session names the workspace root, the image path is
 * confined to it, and the sidecar is keyed by the verified file in the project ledger.
 * @param request - the authenticated request.
 * @param ctx - host context carrying the session service.
 * @returns the JSON response.
 */
export async function serveAnnotations(request: Request, ctx: WorkHost): Promise<Response> {
  const fail = (status: number, text: string): Response =>
    new Response(request.method === 'HEAD' ? null : text, { status, headers: JSON_HEADERS })
  const params = new URL(request.url).searchParams
  const imageRel = safeImageRel(params.get('image') ?? '')
  if (imageRel === undefined) return fail(400, 'invalid image path')
  const project = await requestProject(request, ctx)
  if (project instanceof Response) return project
  const projectRoot = project.root
  try {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const body = JSON.stringify(await imageAnnotations(projectRoot, imageRel))
      return new Response(request.method === 'HEAD' ? null : body, { headers: JSON_HEADERS })
    }
    if (request.method !== 'POST') return fail(405, 'Unsupported method')
    const body = await requestFields(request, MAX_BODY_BYTES)
    if (body instanceof Response) return body
    const current = await changeAnnotation(projectRoot, imageRel, body)
    return new Response(JSON.stringify(current), { headers: JSON_HEADERS })
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return fail(409, 'The selected image or annotation has changed')
    if (error instanceof AnnotationValidationError) return fail(400, error.message)
    if (error instanceof SyntaxError) return fail(400, 'body is not valid JSON')
    return fail(500, error instanceof Error ? error.message : 'annotation store failed')
  }
}
