/** Only the original identity of a file links the two sides of a move. Equal text alone is insufficient. */
import { join } from 'node:path'
import {
  checkedDirectory,
  fileIdentityScope,
  projectEntry,
  projectParts,
  readProjectText,
  replaceProjectText,
  resolveAppHome,
} from 'noven-ledger'
import { git } from './native.ts'

function storage(id: string) {
  return join(resolveAppHome(), 'tracked-' + id + '.json')
}

export async function indexTracked(root: string, id: string) {
  const names = (await git(root, ['ls-files', '-v', '-z'])).split('\0').filter((row) => row.startsWith('H '))
  const entries: [string, string][] = []
  const scope = await fileIdentityScope(root, new Set())
  // Sparse checkouts only need the names actually present. Do not read file contents to identify them.
  for (let start = 0; start < Math.min(names.length, 30000); start += 32) {
    await Promise.all(
      names.slice(start, start + 32).map(async (line) => {
        const path = line.slice(2)
        try {
          await checkedDirectory(root, projectParts(path).slice(0, -1))
          const entry = await projectEntry(root, join(root, path), scope)
          if (entry?.info.isFile() && entry.info.nlink === 1n) entries.push([entry.physical, path])
        } catch {
          /* A missing, unsupported or linked file cannot prove that another file was moved. */
        }
      }),
    )
  }
  await replaceProjectText(storage(id), null, JSON.stringify(entries))
}

export async function trackedSources(id: string): Promise<Map<string, string>> {
  const raw = await readProjectText(storage(id))
  return new Map(raw ? JSON.parse(raw) : [])
}

export async function noteMove(id: string, fileId: string, path: string) {
  // Also support a checkout created before the initial identity index was introduced.
  const file = storage(id)
  const raw = await readProjectText(file)
  const rows = new Map<string, string>(raw ? JSON.parse(raw) : [])
  if (rows.has(fileId) || [...rows.values()].includes(path)) return
  rows.set(fileId, path)
  await replaceProjectText(file, raw, JSON.stringify([...rows]))
}

export async function forgetTracked(id: string) {
  const file = storage(id)
  const raw = await readProjectText(file)
  if (raw) await replaceProjectText(file, raw, '')
}
