import { readDeclaration } from './directory-meta.ts'
import { checkedProjectEntry } from './document-identity.ts'
import { join } from 'node:path'
import { checkedDirectory, entryInfo, invalidEntry, PROJECT_EXCLUSIONS } from './project-files.ts'

/**
 * Resolve a real parent, independently of filenames and project content.
 * @param root Authorized project root.
 * @param parts Checked segments, including the target name.
 * @param options Visibility, creation and parent identity checks.
 * @returns The verified parent directory.
 */
export async function workspaceParent(root: string, parts: readonly string[], options: { create?: boolean; parentId?: unknown; visible?: boolean } = {}): Promise<string> {
  const create = options.create === true && options.parentId === undefined
  let dir = root
  for (const [index, part] of parts.entries()) {
    if (options.visible && (await readDeclaration(root, dir)).view[part] === 'hidden') throw invalidEntry()
    if (index + 1 < parts.length) dir = await checkedDirectory(dir, [part], create)
  }
  const name = parts.at(-1)
  if (name && PROJECT_EXCLUSIONS.has(name.toLowerCase()) && (await entryInfo(join(dir, name)))?.isDirectory()) throw invalidEntry()
  if (options.parentId !== undefined) await checkedProjectEntry(root, dir, options.parentId)
  return dir
}
