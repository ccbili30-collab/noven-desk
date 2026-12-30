import { createSnapshotStore } from 'noven-store'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import type { Desk } from '../desk.ts'
import { notifyUndo } from '../ui/interact.tsx'
import { visitEntry } from './tree-entry.ts'
import { words } from './words.ts'

type Visit =
  | { kind: 'show-media'; id: string; name: string }
  | { kind: 'visit-file'; path: string; line: number | null; column: number | null; locateOnly?: boolean; expectedId?:string }

/**
 * [设计意图] 对话中的项目原件沿用目录树的打开动作。临时影音与图片仍由所属对话展示，
 * 树上只暂放名称和一次性编号，不复制原件。切换项目或接手后，旧定位不能再抢走视野。
 */
export function roomFiles(send: (message: object) => void) {
  const media = createSnapshotStore<{ id: string; name: string; root: string } | null>(null)
  let visit: AbortController | undefined
  let requestNumber=0
  function leaveFile() {
    ++requestNumber
    visit?.abort()
    visit = undefined
    const open = media.getSnapshot()
    if (open) {
      send({ kind: 'leave-media', id: open.id })
      media.set(null)
    }
  }
  function showMedia(root: string, { id, name }: Extract<Visit, { kind: 'show-media' }>) {
    if (
      typeof id !== 'string' ||
      !id ||
      id.length > 128 ||
      typeof name !== 'string' ||
      !name ||
      name.length > 512
    )
      return
    document
      .querySelectorAll<HTMLMediaElement>('.nv-workspace video,.nv-workspace audio')
      .forEach((player) => player.pause())
    media.set({ id, name, root })
  }
  async function open(
    desk: Desk,
    root: string,
    request: Visit,
    activity: StudioActivity | null,
    show: () => void,
    editLine?: string
  ) {
    leaveFile()
    const number=requestNumber
    if (request.kind === 'show-media') return showMedia(root, request)
    const { path, line, column } = request
    if (typeof path !== 'string' || !path || path.length > 4096) return
    const action = new AbortController()
    visit = action
    const edit = activity?.work.edits.find((row) => row.path === path)
    const position =
      line && Number.isSafeInteger(line) && line > 0
        ? { line, column: column && Number.isSafeInteger(column) && column > 0 ? column : 1,
          ...(editLine !== undefined && { edit:true, expected:editLine }) }
        : edit
    const cancel = () => action.abort()
    for (const key of ['pointerdown', 'keydown', 'beforeinput', 'wheel']) {
      window.addEventListener(key, cancel, {
        signal: action.signal,
        capture: true,
        passive: true,
        once: true
      })
    }
    try {
      const found = await visitEntry(desk, root, path, action.signal, show, request.locateOnly === true ? 'desk' : position,request.expectedId)
      if (typeof found !== 'string') return found
      const copy={hidden:words.visitHidden,denied:words.visitDenied,failed:words.visitFailed,missing:words.visitMissing,changed:words.visitChanged}
      const label = path.split('/').at(-1) || path
      const retry = () => {
        if(number===requestNumber && desk.projectFocus.getSnapshot()?.root===root) void open(desk,root,request,activity,show,editLine)
      }
      notifyUndo({text:copy[found].replace('{name}',()=>label),
        ...(found!=='changed' && found!=='hidden' && {retry,retryLabel:words.tryRead})})
      return false
    } finally {
      action.abort()
      if (visit === action) visit = undefined
    }
  }
  return {
    media,
    leaveFile,
    open,
    hide(id: string) {
      if (media.getSnapshot()?.id === id) media.set(null)
    },
    focusMedia: () => send({ kind: 'focus-media', id: media.getSnapshot()?.id })
  }
}
