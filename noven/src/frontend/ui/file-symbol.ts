import { classifyWorkspaceFile } from '../../ledger/file-kind.ts'

/** A file keeps its symbol across the tree, folder preview, drawer, references and trash.
 * The preview editor accepts plain text and tables as well as source code. */
export function fileIconName(path: string) {
  if (/\.(?:txt|log)$/i.test(path)) return 'file'
  if (/\.(?:csv|tsv|xlsx?|ods)$/i.test(path)) return 'table'
  const kind = classifyWorkspaceFile(path)
  if (kind === 'image') return 'pic'
  if (kind === 'video' || kind === 'audio') return kind
  if (kind === 'html' || kind === 'code') return 'code'
  return 'file'
}
