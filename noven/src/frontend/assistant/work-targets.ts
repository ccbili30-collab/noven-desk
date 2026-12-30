import type { WorkspaceEntry } from 'noven-ledger/workspace-model'
import type { FileChange, StudioFile, Work } from '../../protocol/studio-work.d.ts'

export type Target = {
  path: string
  fileId: string
  active: boolean
  light: 'read' | 'write' | 'tool' | 'changed' | 'saved' | 'seen' | 'failed'
  media?: 'image'
  proposal: FileChange['lines'] | undefined
}

function sameFile(file?: StudioFile, row?: WorkspaceEntry) {
  return !!row?.fileId && file?.fileId === row.fileId && file.mtime === row.mtime && !row.dir && !row.hidden
}
export function currentFile(edit: FileChange, row?: WorkspaceEntry) {
  return edit.changeKind !== 'deleted' && sameFile(edit.original, row)
}

/** Only the corresponding original can take over the controls of an active operation. */
export function workOn(work: Work, target: Target) {
  const actions = [work.step, ...(work.parallel ?? [])]
  const step = target.active
    ? actions.find((s) => s && !s.failed && s.action === target.light && s.paths.includes(target.path))
    : undefined
  const waiting = !!step && work.waiting && (step.action === 'write' || actions.length === 1)
  return { step, waiting }
}

export function destinations(work: Work, entries: ReadonlyMap<string, WorkspaceEntry>, since = Infinity) {
  const targets = new Map<string, Target>()
  const include = (
    path: string,
    light: Target['light'],
    proposal?: Target['proposal'],
    media?: Target['media']
  ) => {
    // A closed folder stays closed. Its mark belongs to the folder but opens the file.
    for (let key = path; key; key = key.substring(0, key.lastIndexOf('/'))) {
      const row = entries.get(key)
      if (!row?.fileId || row.hidden || (key !== path && !row.dir)) break
      if (!targets.has(key))
        targets.set(key, {
          path,
          light,
          active: light === 'read' || light === 'write' || light === 'tool',
          fileId: row.fileId,
          ...(key === path && media ? { media } : {}),
          proposal: key === path ? proposal : undefined,
        })
    }
  }
  const signed = (step: Work['step'], done = false) => {
    if (!step || step.failed) return
    for (const original of step.originals ?? []) {
      const { path, file } = original
      if (step.paths.includes(path) && sameFile(file, entries.get(path)))
        include(
          path,
          done ? 'seen' : step.action,
          step.proposals?.find((row) => row.path === path)?.lines,
          step.media
        )
    }
  }
  const failed=work.step
  if(failed?.failed && work.problem?.item===failed.id && !work.stopping && !work.waiting){
    for (const {path,file} of failed.originals ?? []) {
      if (failed.paths.includes(path) && sameFile(file,entries.get(path))) include(path,'failed')
    }
  }
  if (work.working && !work.end && !work.stopping) {
    signed(work.step)
    for (const other of work.parallel ?? []) signed(other)
    for (const agent of work.agents ?? []) if (agent.read) signed(agent.read,true)
  }
  for (const edit of work.edits)
    if (currentFile(edit, entries.get(edit.path)))
      include(edit.path, edit.at > since ? 'saved' : 'changed', edit.at > since ? edit.lines : undefined)
  if (work.read?.at && work.read.at > since && !work.end) signed(work.read, true)
  return targets
}
