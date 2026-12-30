// One limit for a submitted turn, whether it is sent now, queued or linked.
export const referenceLimit = 48

/** Plain references form part of the logged user request, including while it waits in the inbox. */
export const STICKER_SOURCE = 'noven-sticker-ref'

import type { WorkspaceReference } from './works.ts'
export type { WorkspaceReference } from './works.ts'

/**
 * Only these scalar fields belong in a user message. Do not transmit image data,
 * card excerpts, browser session state, the tree or the current prompt.
 * @param raw Untrusted draft reference or log text from one owner.
 * @returns A single data reference. It grants no authority to open a project.
 */
export function parseWorkspaceReference(raw: string | Record<string, unknown>): WorkspaceReference | undefined {
  let value: unknown
  try { value = typeof raw === 'string' ? JSON.parse(raw) : raw } catch { return }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const data = value as Record<string, unknown>
  const { kind, label, root } = data
  if ((kind !== 'selection' && kind !== 'reference') || typeof label !== 'string' || !label ||
    typeof root !== 'string' || !root) return
  const ref: WorkspaceReference = { kind, label, root }
  for (const key of ['room', 'viewId', 'roomId', 'targetId', 'desk', 'deskId', 'stickerId', 'path', 'fileId', 'url', 'cardId', 'characterId', 'moduleId'] as const) {
    const field = data[key]
    if (field === undefined) continue
    if (typeof field !== 'string' || field.includes('\0')) return
    Object.assign(ref, { [key]: field })
  }
  if ((ref.characterId !== undefined || ref.moduleId !== undefined) && !ref.cardId) return
  if (data.folder === true) Object.assign(ref, { folder: true })
  if (data.unavailable === true) Object.assign(ref, { unavailable: true })
  return ref
}

/**
 * Render a compact reference to the submitted original.
 * @param ref Original selection or attachment to describe.
 * @returns A compact model-readable record which the message and queue render as one label.
 */
export function referenceText(ref: WorkspaceReference): string {
  return '[noven-ref:' + STICKER_SOURCE + ' ' + JSON.stringify(ref).replaceAll(']', '\\u005d') + ']'
}

const wireReference = /\[(?:noven|dsh)-ref:noven-sticker-ref (\{[^\]\r\n]*\})\]/gu

/** Read submitted text without exposing work addresses as prose or replaying active selections. */
export function promptText(text: string): string {
  let visible = ''
  let cursor = 0
  for (const match of text.matchAll(wireReference)) {
    const reference = parseWorkspaceReference(match[1]!)
    if (!reference) continue
    const end = match.index + match[0].length
    // The composer appends an implicit selection on a separate line. Preserve the author's whitespace.
    const separator = reference.kind === 'selection' && end === text.length && match.index > cursor
      && (text[match.index - 1] === '\n' || text[match.index - 1] === ' ')
    visible += text.slice(cursor, match.index - (separator ? 1 : 0))
    if (reference.kind !== 'selection') visible += '@' + reference.label
    cursor = end
  }
  return visible + text.slice(cursor)
}

/**
 * Recover the references included in the submitted text.
 * @param text Submitted request text.
 * @returns The actual selection and any pinned references in a single submitted user message.
 */
export function workspaceReferences(text: string): WorkspaceReference[] {
  const refs: WorkspaceReference[] = []
  for (const entry of text.matchAll(wireReference)) {
    const item = parseWorkspaceReference(entry[1]!)
    if (item) refs.push(item)
  }
  return refs
}
/** A linked application is given only human-readable addresses. No editor contents,
 * identifiers or grants are embedded in the text it receives. */
export function linkedAddresses(root:string,refs:readonly WorkspaceReference[]):string|undefined{
  if(!refs.length)return ''
  const values=new Set<string>()
  for(const ref of refs){
    if(ref.kind!=='reference'||ref.root!==root||ref.unavailable)return
    if(ref.path&&ref.fileId)values.add(root+'/'+ref.path)
    else if(!ref.path&&ref.url&&ref.stickerId)values.add(ref.url)
    else return
  }
  return '\n'+[...values].map(value=>/[\r\n]/.test(value)?JSON.stringify(value):value).join('\n')
}
