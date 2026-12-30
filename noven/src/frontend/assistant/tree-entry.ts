import { workspaceIndex } from 'noven-ledger/workspace-model'
import { duration } from '../../controls/motion/timing.ts'
import type { FileChange } from '../../protocol/studio-work.d.ts'
import { currentFile } from './work-targets.ts'
import { markSource } from './mark-original.ts'
import type { Desk } from '../desk.ts'
import { spatialBridge } from '../canvas/spatial-bridge.ts'

export function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    function finish() {
      clearTimeout(id)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const id = setTimeout(finish, ms)
    signal.addEventListener('abort', finish, { once: true })
  })
}

/** Only visible rows in the currently loaded directory can be visited. */
export function treeEntry(desk: Desk, root: string, path: string) {
  const inventory = desk.tree.hooks.tree.getSnapshot()
  if (!inventory || inventory.scope !== root || desk.projectFocus.getSnapshot()?.root !== root)
    return
  const row = workspaceIndex(inventory).byPath.get(path)
  return row && !row.hidden ? row : undefined
}

/** A just-created file can arrive before the directory watcher has reported it. */
export async function refreshEntry(desk: Desk, root: string, path: string, signal: AbortSignal) {
  const outcome = await desk.locateEntry(root,path,signal)
  if (outcome === 'found' && !signal.aborted) return treeEntry(desk,root,path)
}

type Location = { line: number; column: number; expected?: string; edit?: boolean }

function textPosition(text: string, location: Location) {
  let start = 0
  for (let n = 1; n < location.line; n++) {
    start = text.indexOf('\n', start) + 1
    if (!start) return
  }
  const newline = text.indexOf('\n', start)
  const end = newline < 0 ? text.length : newline
  if (location.expected !== undefined && text.slice(start, end) !== location.expected) return
  return { at: Math.min(start + location.column - 1, end), end }
}

/** The author may have a newer draft. Scroll once, only if the quoted line still matches.
 * A click, keystroke or wheel gesture cancels the pending location. */
async function revealText(fileId: string, location: Location, signal: AbortSignal, request?: string) {
  // Handoffs can verify the quoted line in a draft. A bare line number needs this click's fresh read.
  const source = request ? '[data-source-key="' + CSS.escape(request) + '"]' : ''
  const fresh = request && location.expected === undefined ? '[data-read-for="' + CSS.escape(request) + '"]' : ''
  const selector = '.nv-sp-focus-panel[data-work-file="' + CSS.escape(fileId) + '"]' +
    source + fresh + ' textarea.nv-fp-code-area'
  for (let elapsed = 0; !signal.aborted && elapsed < duration.guides; elapsed += duration.swap) {
    const field = document.querySelector<HTMLTextAreaElement>(selector)
    // A reopened editor can still show the previous copy while the new one loads.
    const target = field?.clientHeight && !field.closest('[inert]') && !(location.edit && field.readOnly)
      && field.value.length <= 300000 && textPosition(field.value, location)
    if (!field || !target) {
      await delay(duration.swap, signal)
      continue
    }
    const { at, end } = target
    if (location.edit) {
      field.focus({ preventScroll: true })
      field.setSelectionRange(at, at)
    }
    const ink = markSource(field, [[at, end]])
    ink.go()
    if (location.edit || location.expected === undefined) await delay(duration.beam, signal)
    ink.clear()
    return
  }
}

export async function visitEntry(
  desk: Desk,
  root: string,
  path: string,
  signal: AbortSignal,
  show: () => void,
  position: Location | FileChange | 'desk' | undefined,
  expectedId?:string
) {
  const outcome = await desk.locateEntry(root,path,signal)
  const row = treeEntry(desk,root,path)
  const focus = desk.projectFocus.getSnapshot()
  if (signal.aborted || focus?.root !== root || document.hidden) return
  if (!outcome || outcome!=='found') return outcome
  if (!row?.fileId||(expectedId!==undefined&&(row.dir||row.fileId!==expectedId))) return 'changed' as const
  show()
  const scope = { root, sessionId: focus.sessionId }
  const link = position && position !== 'desk' && 'line' in position
    ? { id:crypto.randomUUID(), line:position.line, column:position.column } : undefined
  const target = position === 'desk' ? position : link
  if (row.dir) {
    spatialBridge.dispatch({ ...scope, kind:'drillDownFolder', folderPath:row.path, fileId:row.fileId })
    spatialBridge.dispatch({ ...scope, kind:'revealEntry', path:row.path })
  } else {
    spatialBridge.dispatch({ ...scope, kind:'openDoc', path:row.path, title:row.title, fileId:row.fileId,
      reveal:true, ...(target && {target}) })
  }
  if (!row.dir && position && position !== 'desk') {
    if ('line' in position) await revealText(row.fileId, position, signal, link?.id)
    else if (!position.clipped && currentFile(position, row)) {
      const first = position.lines.find((part) => part.kind === 'add' && part.line)
      if (first?.line)
        await revealText(row.fileId, { line: first.line, column: 1, expected: first.text }, signal)
    }
  }
  return true
}
