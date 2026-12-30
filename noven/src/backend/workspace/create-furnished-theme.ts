/** Stage the same directory, file and layout operations used by a hand-built room. */
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  checkedDirectory, entryInfo, invalidEntry, moveProjectEntry, occupiedEntry, projectName, withProjectStage,
} from 'noven-ledger'
import { prepareRoomLayout } from 'noven-ledger/workspace'
import type { DeskTile } from 'noven-ledger/workspace-board'
import { isCardDocument, type InitialTheme } from 'noven-ledger/workspace-model'
import { createDocument } from './create-document.ts'
import { changeTheme } from './theme-actions.ts'

/**
 * [设计意图] 一间房的原件和排版要一起交付。先在项目自己的临时目录建好全部文件，
 * 再按最终地址绑定原件身份。最后一步失败仅撤回本次排版，决不清理同名用户目录。
 * @param root Authorized and locked project.
 * @param parent Checked destination parent.
 * @param leaf New room name.
 * @param path Final project-relative address.
 * @param body Shared create_theme operation.
 * @param authorize Recheck the grant before publishing the staged room.
 */
export async function createFurnishedTheme(root: string, parent: string, leaf: string, path: string, body: Record<string, unknown>, authorize?: () => Promise<void>) {
  const initial = body.initial as InitialTheme
  if (!Array.isArray(initial?.modules) || (initial.header !== undefined && !['panorama', 'wash'].includes(initial.header))) throw invalidEntry()
  const target = join(parent, leaf)
  if (await entryInfo(target)) throw occupiedEntry()
  return withProjectStage(parent, 'create', async (stage, check) => {
    const room = await changeTheme(root, stage, leaf, path, { ...body, exclusive: true })
    const first = room.spokes[0]
    if (!first) throw invalidEntry()
    const dir = join(stage, leaf)
    const icons: Record<string, string> = {}
    const layout: Record<string, DeskTile[]> = {}
    for (const item of initial.modules) {
      const spoke = projectName(item?.spoke)
      if (!room.spokes.includes(spoke) || typeof item.content !== 'string' || !isCardDocument(item.content)
        || typeof item.icon !== 'string' || !/^[a-z0-9-]{1,48}$/u.test(item.icon) || !item.rect) throw invalidEntry()
      const label = projectName(item.label)
      const { col, row, w, h } = item.rect
      const cap = 'dir-' + path + '/' + spoke
      const tiles = layout[cap] ??= []
      if (![col, row, w, h].every(Number.isInteger) || col < 0 || row < 0 || w < 1 || h < 1 || col + w > 12 || row + h > 1000
        || tiles.some(t => col < t.col + t.w && col + w > t.col && row < t.row + t.h && row + h > t.row)) throw invalidEntry()
      const folder = await checkedDirectory(dir, [spoke])
      const file = projectName(label + '.html')
      const saved = await createDocument(folder, file, { kind: 'text', content: item.content })
      if (saved !== join(folder, file)) throw occupiedEntry()
      const original = path + '/' + spoke + '/' + file
      icons[cap] = item.icon
      tiles.push({ id: 'file-' + original, path: original, title: label, col, row, w, h })
    }
    await check()
    const ready = await lstat(dir, { bigint: true })
    const placement = await prepareRoomLayout(root, path, dir, {
      layout, icons, ...(initial.header && { header: initial.header }), activeCap: 'dir-' + path + '/' + first,
    })
    await placement.commit()
    try {
      await check()
      await moveProjectEntry(dir, target, ready, authorize)
    } catch (error) {
      await placement.undo()
      throw error
    }
    return room
  })
}
