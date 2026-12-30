/** Only exact, regular files are reviewable. Git's index, filters and sparse flags are not file contents. */
import type { Checkout } from 'noven-protocol'
import { diffArgs, objectMatches, preview } from './changes.ts'
import { EngineeringError, git } from './native.ts'
import { stale } from './source-mutations.ts'

export async function ignored(root: string, path: string) {
  try {
    await git(root, ['check-ignore', '-q', '--', path])
    return true
  } catch (error) {
    if ((error as { code?: number }).code === 1) return false
    throw new EngineeringError('repository')
  }
}

export async function baseFiles(origin: Checkout, paths: string[], copy?: Checkout) {
  const { head, path: root } = origin
  const exact = ['--', ...paths]
  const tracked = new Map<string, string>()
  const conflicts = new Set<string>()
  const entries = await git(root, ['--literal-pathspecs', 'ls-tree', '-z', head, ...exact])
  for (const line of entries.split('\0')) {
    if (!line) continue
    const match = /^(100(?:644|755)) blob ([a-f\d]+)\t(.*)$/s.exec(line)
    if (!match) conflicts.add(line.slice(line.indexOf('\t') + 1))
    else tracked.set(match[3]!, match[1] + ' ' + match[2])
  }
  for (const tree of copy ? [origin, copy] : [origin]) {
    const listed = await git(tree.path, ['--literal-pathspecs', 'ls-files', '-v', '--stage', '-z', ...exact])
    const normal = new Set<string>()
    for (const line of listed.split('\0')) {
      if (!line) continue
      const path = line.slice(line.indexOf('\t') + 1)
      if (!tracked.has(path) || line !== 'H ' + tracked.get(path) + ' 0\t' + path) conflicts.add(path)
      else normal.add(path)
    }
    for (const path of tracked.keys()) if (!normal.has(path)) conflicts.add(path)
    const attrs = (
      await git(tree.path, ['check-attr', '-z', 'diff', 'filter', 'working-tree-encoding', ...exact])
    ).split('\0')
    for (let i = 0; i + 2 < attrs.length; i += 3) {
      const name = attrs[i]!,
        attr = attrs[i + 1],
        value = attrs[i + 2]
      if (attr === 'diff' ? value === 'unset' : !['unspecified', 'unset'].includes(value!)) conflicts.add(name)
    }
  }
  return async (path: string) => {
    if (conflicts.has(path)) throw new EngineeringError('index')
    const base = tracked.get(path)
    if (!base) {
      if ((await ignored(root, path)) || (copy && (await ignored(copy.path, path))))
        throw new EngineeringError('ignored')
      return
    }
    const oid = base.slice(7)
    const content = await git(root, ['cat-file', 'blob', oid])
    if (content.includes('\0') || Buffer.byteLength(content) > 256 * 1024 || !objectMatches(content, oid))
      throw new EngineeringError('unsupported')
    return { content, oid, executable: base.startsWith('100755') }
  }
}

/** Verify both blob IDs against the exact bytes we will publish. No external diff driver or clipped hunks. */
export async function modification(
  root: string,
  head: string,
  path: string,
  old: string,
  next: string,
  reverse: boolean,
) {
  const diff = await git(root, [...diffArgs, '--full-index', ...(reverse ? ['-R'] : []), head, '--', path])
  const pair = /^index ([a-f0-9]+)\.\.([a-f0-9]+) 100(?:644|755)$/m.exec(diff)
  if (!pair || !/^@@ -\d+/m.test(diff) || !objectMatches(old, pair[1]!) || !objectMatches(next, pair[2]!)) stale()
  return preview(diff)
}

export function wholeFile(path: string, content: string, adding: boolean) {
  const sign = adding ? '+' : '-'
  const lines = content.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const newline = content && !content.endsWith('\n') ? '\n\\ No newline at end of file' : ''
  return preview((adding ? '+++ ' : '--- ') + path + '\n' + lines.map((line) => sign + line).join('\n') + newline)
}
