/** Web originals are ordinary project trash items with one private JSON file. */
import { randomUUID } from 'node:crypto'
import { mkdir, rm, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import { invalidEntry, readProjectText, replaceProjectText } from './project-files.ts'
import { readSpatialLayoutSnapshot, writeSpatialLayoutJsonAtomic } from './spatial-layout.ts'
import { stickerFace } from './sticker-faces.ts'
import { webCaption, webSticker } from './web-sticker.ts'
import { layoutStorageKey } from './workspace-model.ts'
import type { ProjectTrashItem } from './workspace-model.ts'
import { checkedProjectEntry, documentIdentity } from './document-identity.ts'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const unavailable = () => invalidEntry('Cannot identify this web sticker')

function checkWeb(item: unknown, id: string): asserts item is Row & { url: string } {
  if (!isRow(item) || item.id !== id || item.entityKind !== 'web.url' || item.isPortal || item.portalTarget ||
      item.path !== undefined || item.folderPath !== undefined || typeof item.url !== 'string' ||
      !webSticker(id, item.url)) throw unavailable()
}

function references(store: Row, id: string) {
  const sources: { board: string; cap: string; rows: unknown[]; index: number; item: Row }[] = []
  const links: Row[] = []
  for (const [board, value] of Object.entries(store)) {
    if (!board.startsWith('noven.sp3:') || layoutStorageKey(store, board) !== board || !isRow(value) || !isRow(value.layout)) continue
    for (const [cap, rows] of Object.entries(value.layout)) {
      if (!Array.isArray(rows)) continue
      for (const [index, item] of rows.entries()) {
        if (!isRow(item)) continue
        if (item.id === id && !item.isPortal) sources.push({ board, cap, rows, index, item })
        if (item.isPortal && isRow(item.portalTarget) && item.portalTarget.id === id) links.push(item.portalTarget)
      }
    }
  }
  if (sources.length > 1) throw unavailable()
  return { source: sources[0], links }
}

/**
 * [设计意图] 同一网址可放多张独立贴纸。丢弃按原件编号，网址与外观存入真实废纸篓。
 * 原位只留还原标识，目录改名也能找回所在工作台。链接保留它们各自的排版。
 * 清空后保留链接的失效编号，即使又有同网址贴纸也不能接管。
 * @param root Authorized project with the layout queue held.
 * @param id Web sticker ID.
 * @returns A discard operation that records the actual held file before removing the sticker.
 */
export async function prepareWebDiscard(root: string, id: unknown) {
  if (typeof id !== 'string' || !id || id.length > 255) throw unavailable()
  const { raw, store } = await readSpatialLayoutSnapshot(root)
  const { source, links } = references(store, id)
  if (!source || source.board.startsWith('noven.sp3:dir:.noven/trash/') || source.cap.startsWith('dir-.noven/trash/')) throw unavailable()
  const { item, rows, index } = source
  checkWeb(item, id)
  const row: ProjectTrashItem = {
    id: randomUUID(), web: id,
    name: stickerFace(store,id).label || webCaption(item.url, item.title),
    originPath: source.cap, isDir: false, trashedAt: Date.now(),
  }
  const content = JSON.stringify({ version: 1, sticker: item })
  rows[index] = { id, trashedWeb: row.id }
  for (const link of links) if (!link.trashId) link.trashId = row.id
  return async (base: string, register: (entry: ProjectTrashItem) => Promise<string>) => {
    const dir = join(base, row.id)
    const file = join(dir, 'web.json')
    await mkdir(dir)
    await replaceProjectText(file, null, content)
    const saved = await documentIdentity(root, file)
    if (!saved) throw unavailable()
    const receipt = { ...row, fileId: saved.id }
    try {
      await register(receipt)
      await writeSpatialLayoutJsonAtomic(root, store, raw)
      return receipt
    } catch (error) {
      await checkedProjectEntry(root, file, receipt.fileId)
      await rm(file)
      await rmdir(dir)
      throw error
    }
  }
}

function recoverInHall(store: Row, root: string, sticker: Row) {
  const key = layoutStorageKey(store, 'noven.sp3:ws:' + root)
  const board = store[key] ??= {}
  if (!isRow(board)) throw unavailable()
  const layout = board.layout ??= {}
  if (!isRow(layout)) throw unavailable()
  const items = layout['workspace-board'] ??= []
  if (!Array.isArray(items)) throw unavailable()
  // Only used after permanently removing the parent desk. New geometry is assigned in the hall.
  delete sticker.col
  delete sticker.row
  items.push(sticker)
}

/**
 * @param root Serialized project.
 * @param file Checked trash path.
 * @param entry Original trash receipt.
 * @returns The restored location, falling back to the hall if the original desk was purged.
 */
export async function restoreWeb(root: string, file: string, entry: ProjectTrashItem) {
  const body = JSON.parse(await readProjectText(file) ?? 'null')
  if (!entry.web || body?.version !== 1) throw unavailable()
  const sticker: unknown = body.sticker
  checkWeb(sticker, entry.web)
  const { raw, store } = await readSpatialLayoutSnapshot(root)
  const { source, links } = references(store, entry.web)
  if (source) {
    if (source.item.trashedWeb !== entry.id) throw unavailable()
    if (source.board.startsWith('noven.sp3:dir:.noven/trash/') || source.cap.startsWith('dir-.noven/trash/')) {
      throw invalidEntry('restoreParent')
    }
    source.rows[source.index] = sticker
  } else recoverInHall(store, root, sticker)
  for (const link of links) if (link.trashId === entry.id) delete link.trashId
  const committed = await writeSpatialLayoutJsonAtomic(root, store, raw)
  try {
    await checkedProjectEntry(root, file, entry.fileId)
    await rm(file)
  }
  catch (error) {
    await writeSpatialLayoutJsonAtomic(root, JSON.parse(raw ?? '{}'), committed)
    throw error
  }
  return source?.cap ?? 'workspace-board'
}
