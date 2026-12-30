import { documentQuery, type DocumentOwner } from 'noven-ledger/document-client'

/** The browser requests the selected file even when a new entry has taken its old address. */
export function appearanceMediaUrl(route: 'asset' | 'audio-asset' | 'video-asset', session: DocumentOwner,
  path: string, revision: number, fileId?: string) {
  const query = documentQuery(session)
  query.set('path', path)
  query.set('revision', String(revision))
  if (fileId) query.set('fileId', fileId)
  return `api/noven-appearance/${route}?${query.toString()}`
}
