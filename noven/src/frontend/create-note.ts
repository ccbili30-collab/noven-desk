/** Real document creation from the file tree, a desk or a conflict recovery dialog. */
import type { ProjectAddr } from './project-address.ts'
import { folderOp } from './workspace-api.ts'

/** @returns A portable name stem for a newly typed note, never for resolving an existing work. */
export function safeFileStem(name: string): string {
  return name.trim().replace(/[\p{Cc}\p{Cf}/\\:*?"<>|]/gu, '-').replace(/^\.+|\.+$/gu, '').slice(0, 48) || 'Note'
}

type NewDocument = { kind: 'note' | 'page'; title: string }
  | { kind: 'text'; filename: string; content: string }

/**
 * Only the host chooses a free filename and writes to it. The browser never tries an overwrite.
 * @param addr Project selected at the time the action was requested.
 * @param dir Existing destination or the empty string for the project hall.
 * @param parentId The folder selected before submitting, absent at the project root.
 * @param request A new template or a verbatim copy of an unsaved edit.
 * @returns The exact project-relative path in the host's creation receipt.
 */
export async function createProjectDoc(addr: ProjectAddr, dir: string, parentId: string | undefined, request: NewDocument): Promise<string> {
  const filename = request.kind === 'text' ? request.filename
    : safeFileStem(request.title) + (request.kind === 'note' ? '.md' : '.html')
  const result = await folderOp(addr, {
    op: 'create_document', parentId, kind: request.kind, path: dir ? dir + '/' + filename : filename,
    ...(request.kind === 'text' ? { content: request.content } : {}),
  })
  if (!result.path) throw new Error('File creation returned no path')
  return result.path
}
