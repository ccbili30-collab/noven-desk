import { physicalDesk } from './physical-desk.ts'
import type { CreatePrompt } from './desk-creation.ts'
import { safeFileStem } from '../create-note.ts'

type Prompt = (prompt: CreatePrompt) => boolean
const hosts = new WeakMap<Document, Prompt>()
export function bindReplyDesk(doc: Document, prompt: Prompt) {
  hosts.set(doc, prompt)
  return () => {
    if (hosts.get(doc) === prompt) hosts.delete(doc)
  }
}

// The answer belongs to the board on which it appeared. A drag can only open the ordinary
// creation dialog there. Never transport the answer in a cross-frame message.
export function replyDesk(root: string) {
  const frame = document.querySelector<HTMLIFrameElement>('iframe.nv-sp-frame')
  const doc = frame?.contentDocument
  const desk = doc && physicalDesk.get(doc)
  const initial = desk?.describe()
  if (!frame || !doc || !initial || initial.root !== root || !desk?.noteTarget || !hosts.has(doc))
    return
  return (replyText: string, point?: { x: number; y: number }) => {
    const current = desk.describe()
    if (
      !frame.isConnected ||
      frame.contentDocument !== doc ||
      physicalDesk.get(doc) !== desk ||
      current.busy ||
      current.root !== root ||
      current.scope !== initial.scope ||
      current.cap !== initial.cap
    )
      return
    const rect = frame.getBoundingClientRect()
    const hit = point && { x: point.x - rect.left, y: point.y - rect.top }
    if (hit && !desk.metrics().board.contains(doc.elementFromPoint(hit.x, hit.y))) return
    const target = desk.noteTarget?.(hit)
    if (!target || target.capId !== initial.cap) return
    const title = replyText
      .trim()
      .split(/[。！？\n]/u)[0]!
      .replace(/^[#>\s*-]+/, '')
    return hosts.get(doc)?.({
      kind: 'requestCreation',
      scope: initial.scope,
      createKind: 'doc',
      ...target,
      initial: safeFileStem(Array.from(title).slice(0, 18).join('')),
      replyText
    })
  }
}
