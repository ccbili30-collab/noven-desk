/** A submitted request owns its references, independent of the live window or executor. */
import { invalidEntry, projectName } from './project-files.ts'
import type { FolderTarget } from './workspace-model.ts'

import type { WorkspaceRequest } from 'noven-protocol'
export type { SubmittedWorkspace, WorkspaceRequest } from 'noven-protocol'

type Fields = Record<string, unknown>

/**
 * Locate new originals on the desk the user had in front of them at submission.
 * @param request Captured instruction with the original room and folder identities.
 * @returns A verified address to check before publication, or the project root for a hall request.
 */
export function selectedDesk(request: WorkspaceRequest): FolderTarget | undefined {
  const selected = request.refs?.findLast(ref => ref.kind === 'selection')
  if (!selected?.room && !selected?.desk) return
  if (!selected.room || !selected.desk || !selected.deskId) throw invalidEntry('请重新选择工作台。')
  return { path: selected.desk, fileId: selected.deskId }
}

/**
 * @param request The original and checked references for this turn, in the same order.
 * @param path Path supplied by the tool, possibly from before a rename.
 * @returns The selected original at its verified current address, if one was referenced.
 */
export function selectedOriginal(request: WorkspaceRequest, path: string): FolderTarget | undefined {
  const index = request.submitted?.findIndex(ref => ref.path === path && !!ref.fileId)
  const current = index !== undefined && index >= 0 ? request.refs?.[index] : request.refs?.find(ref => ref.path === path)
  if (current?.path && current.fileId) return { path: current.path, fileId: current.fileId }
}

/**
 * Fill missing tool arguments from the submitted selection.
 * @param input Tool arguments with any explicit destination supplied by the caller.
 * @param request Original user context and authorization.
 * @returns Shared defaults for both executors. Explicit paths and the explicit hall always win.
 */
export function workspaceDefaults(input: Fields, request: WorkspaceRequest): Fields {
  const selected = request.refs?.findLast(ref => ref.kind === 'selection')
  // A queued instruction can still name a previously selected file by its old address.
  // Resolve only an explicit, matching selection. Creation always respects the requested path.
  if (input.op !== 'create_document' && input.op !== 'create_dir' && input.op !== 'create_theme') {
    const key = input.op === 'move_into_folder' ? 'from' : 'path'
    if (typeof input[key] === 'string') {
      const current = selectedOriginal(request, input[key])
      if (current && (input.fileId === undefined || input.fileId === current.fileId)) {
        input = { ...input, [key]: current.path, fileId: current.fileId }
      }
    }
  }
  if (input.op === 'create_document') {
    const kind = input.kind ?? (typeof input.content === 'string' ? 'text' : 'note')
    if (input.path !== undefined) return { ...input, kind }
    const name = projectName(input.name)
    const file = name.includes('.') ? name : name + (kind === 'page' ? '.html' : '.md')
    const desk = selectedDesk(request)
    return desk ? { ...input, kind, path: desk.path + '/' + file, parentId: desk.fileId } : { ...input, kind, path: file }
  }
  if (input.room !== undefined || input.desk !== undefined || !selected) return input
  if (!['get_state', 'arrange', 'set_masthead'].includes(String(input.op))) return input
  return { ...input, room: selected.room, desk: selected.desk }
}
