import { volatileDocuments } from './document-draft.ts'
import { draftKeys } from '../ui/cold-store.ts'
import { classifyWorkspaceFile, isTextEditableKind } from 'noven-ledger/workspace-board'

export type DraftAddress = { readonly path: string; readonly fileId: string; readonly when: number }

function pair(encoded: string): [string, string] | undefined {
  try {
    const row: unknown = JSON.parse(encoded)
    if (Array.isArray(row) && row.length === 2 && row.every(part => typeof part === 'string' && part)) {
      return [row[0], row[1]]
    }
  } catch { /* Earlier drafts still open from their verified original. */ }
}

/**
 * A path is only a label. A different file at the old path must never receive a draft.
 * @param directoryId Identity of the currently open project.
 * @returns The newest address per original, without reading or claiming the draft itself.
 */
export async function projectDrafts(directoryId: string): Promise<readonly DraftAddress[]> {
  if (!directoryId) return []
  const keys = await draftKeys('document-draft', '["document",')
  const found = new Map<string, DraftAddress>()
  function add(owner: string, address: string, when: number) {
    const ref = pair(address)
    if (!ref || ref[0] !== directoryId) return
    const path = ref[1]
    const file = pair(owner)
    if (file?.[0] !== 'document' || !Number.isSafeInteger(when) || when <= 0 ||
        path.includes('\\') || path.includes('\u0000') || path.split('/').some(p => !p || p === '..' || p === '.') ||
        !isTextEditableKind(classifyWorkspaceFile(path))) return
    const fileId = file[1]
    if (!found.has(fileId)) found.set(fileId, { path, fileId, when })
  }
  for (const { owner, address, when } of volatileDocuments()) add(owner, address, when)
  for (const key of keys) {
    const [owner, stamp, address] = key.split('\u001f')
    if (owner && stamp && address) add(owner, address, Number(stamp.split('-')[0]))
  }
  return [...found.values()].sort((a,b) => b.when - a.when)
}
