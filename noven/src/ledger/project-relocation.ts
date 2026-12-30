/** Coordinate the project directory, layout and sidebar registration with the workspace's sessions. */
import { mkdir, realpath, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { withRegistrationMove } from './registry.ts'
import { relocateLayout } from './layout-changes.ts'
import { carryLinkedWorks } from './link-targets.ts'
import { transferInventory } from './workspace-inventory.ts'
import { stageDirectoryMove } from './directory-move.ts'
import { checkedDirectory, entryInfo, insideDirectory, occupiedEntry, projectAddresses, projectDirectoryId, readProjectText, replaceProjectText } from './project-files.ts'
import { readTrashIndex, trashPath } from './trash-index.ts'
import { placementOwners } from './layout-owners.ts'
import { readLayoutFile, replaceSpatialLayoutText, writeLayoutFile } from './spatial-layout.ts'

type Transfer = Awaited<ReturnType<typeof stageDirectoryMove>>
type ProjectTransfer = (source: string, destination: string) => Promise<Transfer>

// Change only the keys and media addresses that encode this project. Other text belongs to its author.
async function prepareLayout(root: string, from: string, to: string) {
  const { raw, store } = await readLayoutFile(root)
  if (raw === null) return
  const moved = relocateLayout(store, from, to)
  if (!moved.changed) return
  const written = await writeLayoutFile(root, moved.store, raw)
  return () => replaceSpatialLayoutText(root, written, raw)
}

// 只有跨卷复制需要核对每件原物。同卷搬家和重新定位保留了目录和文件的实体身份。
// 此处两份实物都在，最末一次整目录校验成功之后才允许交出旧件。
async function carryCopy(from: string, to: string) {
  const { rows } = await transferInventory(from)
  const originals: { path: string; fileId: string; folder: boolean }[] = []
  for (const item of (await readTrashIndex(from)).items) {
    const path = trashPath(item)
    if (item.fileId) originals.push({ path, fileId: item.fileId, folder: item.isDir })
    // A separately discarded manuscript may need a parent inside this folder.
    // Walk only registered directories, using the same identities as the project.
    if (!item.isDir) continue
    const held = await checkedDirectory(from, path.split('/'))
    for (const child of (await transferInventory(held, from)).rows) {
      rows.push({ ...child, path: path + '/' + child.path })
    }
  }
  for (const row of rows) {
    if (row.fileId) originals.push({ path: row.path, fileId: row.fileId, folder: !!row.dir })
  }
  const { store } = await readLayoutFile(to)
  await carryLinkedWorks(store, from, to, true, [...originals, ...placementOwners(store)])
}

/**
 * [设计意图] 项目和会话共用一份搬家结果。准备时改写明确含有项目位置的排版字段，
 * 原样保留旧版记录和作品正文。只有所有会话通过核对才交出原件。
 * 出错时按原始字节恢复排版，遇到同期编辑则停下来保留双方。
 * @param from Registered project path.
 * @param to Resolved target, with a checked parent.
 * @param mode Physical move or rebind.
 * @param expectedId Directory the user chose to move or reattach.
 * @param run Workspace operation that invokes the transfer after releasing its writers.
 * @returns The verified workspace registration.
 */
export function relocateProject<T>(
  from: string, to: string, mode: 'move' | 'rebind', expectedId: string,
  run: (stage: ProjectTransfer) => Promise<T>,
): Promise<T> {
  return withRegistrationMove(from, to, mode, expectedId, (_directory, publish) => run(async (source, destination) => {
    if (source !== from || destination !== to || insideDirectory(from, to, true)) throw occupiedEntry()
    const move = mode === 'move'
    const root = move ? from : to
    if (await projectDirectoryId(root) !== expectedId) throw occupiedEntry()
    if (await realpath(root) !== root || await entryInfo(move ? to : from)) throw occupiedEntry()
    if (move) {
      await mkdir(dirname(to), { recursive: true })
      if (await realpath(dirname(to)) !== dirname(to)) throw occupiedEntry()
    }
    const restore = await prepareLayout(root, from, to)
    let dir: Transfer | undefined
    try {
      if (move) dir = await stageDirectoryMove(from, to, expectedId)
      if (!dir?.copied && await projectDirectoryId(to) !== expectedId) throw occupiedEntry()
      if (dir?.copied) await carryCopy(from, to)
    } catch (error) {
      await dir?.rollback()
      if (await projectDirectoryId(root) === expectedId) await restore?.()
      throw error
    }
    return {
      commit: () => publish(async () => {
        const target = await projectDirectoryId(to)
        if (!target || (!dir?.copied && target !== expectedId)) throw occupiedEntry()
        const previous = await projectAddresses(expectedId, target === expectedId)
        const next = target === expectedId ? previous : await projectAddresses(target, true)
        if (next !== previous && next.raw !== null) throw occupiedEntry()
        const text = JSON.stringify({
          scope: dir?.copied ? to : previous.scope ?? from,
          previous: [...new Set([...previous.previous, from])],
        }) + '\n'
        await replaceProjectText(next.path, next.raw, text)
        try {
          if (dir) await dir.commit()
          else if (await projectDirectoryId(to) !== target) throw occupiedEntry()
        } catch (error) {
          if (next.raw !== null) await replaceProjectText(next.path, text, next.raw)
          else if (await readProjectText(next.path) === text) await unlink(next.path)
          throw error
        }
      }),
      async rollback() {
        await dir?.rollback()
        if (await projectDirectoryId(root) === expectedId) await restore?.()
      },
    }
  }))
}
