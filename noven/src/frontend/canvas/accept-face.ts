import { faceOwner, stickerFace, type DeskTile, type LayoutData } from 'noven-ledger/workspace-board'
import { undoArrangement } from 'noven-ledger/desk-arrangement'
import type { DeskView } from './desk-binding.ts'
import type { LayoutSession } from './layout-session.ts'
import { relinquish } from './physical-desk.ts'

/** A local preview cannot claim success until the ordinary layout writer has
 * acknowledged it. A failed save can still be retried, or the disk copy kept. */
function recovered(writer: LayoutSession, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const check = () => {
      if (!signal.aborted && writer.get().status !== 'ready') return
      release()
      signal.removeEventListener('abort',check)
      if (signal.aborted) reject(relinquish())
      else resolve()
    }
    const release = writer.subscribe(check)
    signal.addEventListener('abort', check, { once:true })
    check()
  })
}

type Change = {
  tile: DeskTile
  writer: LayoutSession
  observed: Readonly<Record<string,string>> | undefined
  signal: AbortSignal
  history: DeskView['history']
  key: string
  before: LayoutData
  next: LayoutData
  current: () => boolean
  canUndo: () => boolean
  onFailure: () => void
}

/** Manual covers and proposed artwork share one human decision, one write and
 * a conditional undo. Refuse replacements even if a path stayed identical. */
export async function acceptFace(change: Change) {
  const {tile,writer,before,next,key,observed,history,signal} = change
  const owner = faceOwner(tile)
  if (!owner) throw relinquish()
  const undo = undoArrangement(before, next, key)
  const art = (data:LayoutData) => {
    const {cover,illustration} = stickerFace(data, owner)
    return JSON.stringify([cover,illustration])
  }
  const intended = art(next)
  let staged = false
  try {
    await writer.update(current => {
      signal.throwIfAborted()
      if (current !== before || !change.current()) throw relinquish()
      staged = true
      return next
    },observed)
  } catch (error) {
    if (!staged || !writer.get().saved) throw error
    change.onFailure()
    await recovered(writer, signal)
  }
  const saved = writer.get()
  if (saved.status !== 'ready' || art(saved.data) !== intended) throw relinquish()
  history?.(() => writer.update(data => {
    if (!change.canUndo() || art(data) !== intended) throw relinquish()
    return undo(data)
  },observed))
}
