/**
 * [设计意图] 导入只增加作品。单文件借用统一的防覆盖写入，一组文件先在同卷的
 * 隐藏目录完整解包，再一次移入独立目录。不能把旧目录当作暂存区，也不合并同名目录。
 * 仅清理本次持有的暂存目录。落位失败时保留原始包，不能把半成品报成成功。
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  checkedDirectory, createProjectFile, invalidEntry, moveProjectEntry, projectName,
  projectParts, projectEntry, workIdentity, vacantFolder, withProjectStage, workspaceParent,
} from 'noven-ledger'
import type { ImportLanded } from 'noven-ledger/project-import'
import type { ImportPlan } from './import-plan.ts'

async function destination(root: string, parts: string[], leaf: string, expected?: string) {
  const dir = await workspaceParent(root, [...parts, leaf], { create: true, parentId: expected }).catch(error => {
    if (error.code === 'EINVAL') throw Object.assign(invalidEntry('Protected destination'), { code: 'EACCES' })
    throw error
  })
  return dir
}

function pathIn(base: string, leaf: string) {
  return !base ? leaf : !leaf ? base : base + '/' + leaf
}

// Publish the original identity of the entry that will open. Paths in a room-sized
// import can number in the thousands. Only the first work or file opens automatically.
async function openedIdentity(root: string, path: string) {
  const physical = (await projectEntry(root, path))?.physical
  if (!physical) throw invalidEntry()
  return (await workIdentity(physical)).id
}

/** @returns Exact paths relative to the authorized project. Call on that project's storage queue. */
export async function placeImport(root: string, target: string, targetId: string | undefined, plan: ImportPlan, name: string, bytes: Uint8Array) {
  const { report } = plan
  const parts = target === '' ? [] : projectParts(target).map(projectName)
  if (report.blocked) throw invalidEntry()
  if (report.kind === 'file') {
    const dir = await destination(root, parts, name, targetId)
    const file = basename(await createProjectFile(dir, name, bytes))
    return [{ type: 'file', name: file, path: pathIn(target, file), fileId: await openedIdentity(root, join(dir, file)) }]
  }
  return withProjectStage(root, 'import', async (temp, check) => {
    const leaf = report.suggestion
    const payload = join(temp, 'content')
    const items: ImportLanded[] = []
    if (!plan.archive) throw invalidEntry()
    await mkdir(payload)
    for (const [path, data] of plan.archive.entries) {
      const directory = path.endsWith('/')
      const parts = projectParts(directory ? path.slice(0, -1) : path).map(projectName)
      if (directory) {
        await checkedDirectory(payload, parts, true)
        continue
      }
      const file = parts.pop()!
      const parent = await checkedDirectory(payload, parts, true)
      await writeFile(join(parent, file), data, { flag: 'wx' })
      items.push({ type: 'file', name: file, path })
    }
    const dir = await destination(root, parts, leaf, targetId)
    const first = items[0]
    if (first) items[0] = { ...first, fileId: await openedIdentity(root, join(payload, first.path)) }
    const final = await vacantFolder(dir, leaf)
    await check()
    await moveProjectEntry(payload, final)
    const folder = basename(final)
    const base = pathIn(target, folder)
    if (!items.length) return [{ type: 'folder', name: folder, path: base }]
    return items.map(item => ({ ...item, path: pathIn(base, item.path) }))
  })
}
