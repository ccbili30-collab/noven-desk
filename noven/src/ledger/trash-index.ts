/** Receipts shared by project relocation, the room and the trash commands. */
import { checkedDirectory, entryInfo, invalidEntry, projectParts, readProjectText } from './project-files.ts'

import { join } from 'node:path'
import type { ProjectTrashItem } from './workspace-model.ts'

export const idPattern = /^[A-Za-z0-9_-]{8,64}$/
export const trashDir = ['.noven', 'trash']

function validOwner(id: unknown): boolean {
  return typeof id === 'string' && /^[a-f0-9]{64}$/u.test(id)
}

/** @returns The project-relative name of a single validated trash item. */
export function trashPath(row: ProjectTrashItem): string {
  return [...trashDir, row.id, row.web ? 'web.json' : row.name].join('/')
}

/** @returns Only the physical contents still held, plus the original bytes for a conditional update. */
export async function readTrashIndex(root: string) {
  let raw: string | null = null
  const items: ProjectTrashItem[] = []
  try {
    const base = await checkedDirectory(root, trashDir)
    raw = await readProjectText(join(base, 'index.json'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  if (raw === null) return { raw, items }
  const data = JSON.parse(raw)
  if (data?.version !== 1 || !Array.isArray(data.items)) throw invalidEntry('Invalid trash index')
  const seen = new Set<string>()
  for (const received of data.items) {
    // Historical private folders can be recovered as ordinary visible folders.
    // Nothing else learns the old address, and a read never rewrites the receipt.
    const row = visibleReceipt(received)
    if (typeof row?.id !== 'string' || !idPattern.test(row.id) || row.id.startsWith('held-') || row.recoverOnly !== undefined || seen.has(row.id) ||
        (row.fileId !== undefined && !validOwner(row.fileId)) || (row.parentId !== undefined && !validOwner(row.parentId)) ||
        typeof row.isDir !== 'boolean' || typeof row.originPath !== 'string' || typeof row.name !== 'string' ||
        (row.web !== undefined ? (row.isDir || typeof row.web !== 'string' || !row.web) : projectParts(row.originPath).at(-1) !== row.name) ||
        !Number.isFinite(row.trashedAt) || (row.view !== undefined && typeof row.view !== 'string') ||
        (row.position !== undefined && (!Number.isSafeInteger(row.position) || row.position < 0)) ||
        (row.connected !== undefined && typeof row.connected !== 'boolean')) throw invalidEntry('Invalid trash item')
    seen.add(row.id)
    let dir: string
    try { dir = await checkedDirectory(root, [...trashDir, row.id]) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    const info = await entryInfo(join(dir, row.web ? 'web.json' : row.name))
    if (!info) continue
    if (!(row.isDir ? info.isDirectory() : info.isFile())) throw invalidEntry('Trash item changed')
    items.push(row)
  }
  return { raw, items }
}

function visibleReceipt(row: ProjectTrashItem & { workId?: unknown }) {
  if (row?.workId === undefined) return row
  const { workId, ...entry } = row
  if (!entry.isDir || !workId || typeof workId !== 'string' || typeof entry.originPath !== 'string') {
    throw invalidEntry('Invalid trash receipt')
  }
  if (!entry.originPath.startsWith('.noven/cards/')) return entry
  if (entry.originPath !== '.noven/cards/' + entry.name) throw invalidEntry('Invalid trash receipt')
  const { parentId: _parent, connected: _connected, position: _position, view: _view, ...item } = entry
  return { ...item, originPath: item.name }
}
