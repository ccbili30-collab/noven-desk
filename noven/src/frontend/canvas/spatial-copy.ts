/** Independent originals. Paste and Duplicate share the project's ordinary action queue. */
import type { WorkspaceFile } from 'noven-ledger/workspace-model'
import { folderOp, WorkspaceActionError } from '../workspace-api.ts'

/**
 * @param root Authorized project of the clipboard or selected entry.
 * @param source Original chosen before the action was queued.
 * @param destination Omit for a sibling copy. An empty path explicitly means the project page.
 * @returns Where the new work actually landed. Only a confirmed copy is a success.
 */
export async function copyPath(root: string, source: WorkspaceFile, destination?: WorkspaceFile): Promise<string> {
  const receipt = await folderOp({ root }, {
    op: 'duplicate', path: source.path, fileId: source.fileId,
    toDir: destination?.path, toDirId: destination?.fileId,
  })
  if (!receipt.path) throw new WorkspaceActionError(0, 'Missing copy receipt')
  return receipt.path
}
