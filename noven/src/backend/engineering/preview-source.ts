import { createHash, randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { dirname, join, posix, relative, sep } from 'node:path'
import { readProjectText, replaceProjectText, resolveAppHome } from 'noven-ledger'
import type { SourcePoint } from 'noven-protocol'
import { EngineeringError } from './native.ts'
import { sourceFile } from './source.ts'
import { studioFileVersion } from '../studio-address.ts'

const location = /^(src\/(?:frontend|controls)\/[\w./-]+\.tsx):([1-9]\d{0,5}):([1-9]\d{0,5}):([a-f0-9]{20})$/
const file = 'preview-point'

/** A preview can only publish a location to its own profile. No editor or agent is invoked. */
export async function point(locationKey: unknown) {
  const run = process.env.NOVEN_PREVIEW_RUN
  if (!run || typeof locationKey !== 'string' || locationKey.length > 512 || !location.test(locationKey)) {
    throw new EngineeringError('invalid', 400)
  }
  const path = join(resolveAppHome(), file)
  const resolved = await resolvePoint(dirname(import.meta.dirname), '', locationKey).catch(() => undefined)
  await replaceProjectText(
    path,
    await readProjectText(path),
    JSON.stringify({ run, selection: randomUUID(), locationKey: resolved?.location ?? '' }),
  )
  return { ok: !!resolved }
}

async function resolvePoint(root: string, prefix: string, key: string): Promise<SourcePoint | undefined> {
  const match = location.exec(key)
  if (!match) return
  const path = posix.join(prefix, match[1]!)
  const original = await studioFileVersion(root, path, Date.now())
  const source = await sourceFile(root, path)
  if (!source || !original || original.fileId !== source.fileId || createHash('sha256').update(source.content).digest('hex').slice(0, 20) !== match[4]) return
  const line = Number(match[2]),
    column = Number(match[3])
  const lines = source.content.split(/\r?\n/)
  const tag = /^<([a-z][\w-]*)\b/.exec(lines[line - 1]?.slice(column - 1) ?? '')?.[1]
  if (!tag) return
  const component = [
    ...lines
      .slice(0, line)
      .join('\n')
      .matchAll(/\b(?:function|const)\s+([A-Z]\w*)\b/g),
  ].at(-1)?.[1]
  const related: string[] = []
  for (const found of source.content.matchAll(/^import\s+(?:[^'"\n]*?from\s+)?['"](\.[^'"\n]+)['"]/gm)) {
    const name = found[1]!
    if (!name.endsWith('.css') && !name.includes('/motion/')) continue
    const other = posix.join(posix.dirname(path), name)
    if (other.startsWith(prefix + 'src/') && (await sourceFile(root, other))) related.push(other)
    if (related.length >= 6) break
  }
  return { location: key, path, fileId: original.fileId, revision: original.revision, line, column, tag, related, ...(component && { component }) }
}

export function checkSource(root: string, buildRoot: string, key: string) {
  const prefix = relative(root, buildRoot).split(sep).join('/')
  if (!prefix || prefix === 'noven') return resolvePoint(root, prefix ? prefix + '/' : '', key)
}

/** Listen only for an active, verified build. Treat selections from a candidate as untrusted hints. */
export function followSource(
  ticket: string,
  run: string,
  root: string,
  buildRoot: string,
  show: (point?: SourcePoint) => void,
) {
  const directory = dirname(ticket)
  let current = 0
  let closed = false
  async function read() {
    const index = ++current
    const raw = await readProjectText(join(directory, file))
    if (!raw || raw.length > 1024) return
    const record = JSON.parse(raw)
    if (record.run !== run || typeof record.locationKey !== 'string') return
    const point = await checkSource(root, buildRoot, record.locationKey)
    if (index === current && !closed) show(point)
  }
  const update = () => {
    void read().catch(() => {})
  }
  const watcher = watch(directory, { persistent: false }, (_, name) => {
    if (name === file) update()
  })
  watcher.on('error', () => watcher.close())
  update()
  return () => {
    closed = true
    watcher.close()
  }
}
