/** Read bounded ordinary sources through the same identity checks as the document editor. */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { checkedDirectory, entryInfo, projectParts, readDocumentText } from 'noven-ledger'

export const fingerprint = (values: readonly unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex')

export async function sourceFile(root: string, path: string) {
  const parts = projectParts(path)
  const name = parts.pop()!
  const dir = await checkedDirectory(root, parts)
  const file = join(dir, name)
  return loadSource(root, file, path, dir, name)
}

export async function loadSource(root: string, file: string, path: string, dir: string, name: string) {
  const info = await entryInfo(file)
  if (!info?.isFile() || info.nlink !== 1 || info.size > 256 * 1024) return
  const { content, fileId } = await readDocumentText(root, file)
  if (content === null || !fileId || content.includes('\0')) return
  return { name, path, dir, file, content, fileId, mode: info.mode & 0o777 }
}
export type SourceFile = NonNullable<Awaited<ReturnType<typeof sourceFile>>>
