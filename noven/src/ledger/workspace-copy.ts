/** Publish a copy only after its presentation and independent works are complete. */
import { constants, type BigIntStats } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readlink, symlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { copyThemeConnections } from './directory-meta.ts'
import { SelectionChanged } from './document-identity.ts'
import { entryInfo, invalidEntry, moveProjectEntry, projectFolderName, sameEntry, suffixedName } from './project-files.ts'
import { withProjectStage } from './project-mutations.ts'
import { prepareSceneCopy } from './scene-copy.ts'
import { prepareSpatialCopy } from './spatial-references.ts'

async function verifySource(file: string, before: BigIntStats) {
  const info = await lstat(file, { bigint: true }).catch(error => {
    if (error.code === 'ENOENT') throw new SelectionChanged()
    throw error
  })
  if (!sameEntry(info, before) || info.size !== before.size || info.mtimeNs !== before.mtimeNs ||
    info.ctimeNs !== before.ctimeNs) throw new SelectionChanged()
}

// [设计意图] 游戏工程的依赖可包含相对链接。只还原所选目录内能独立工作的链接，
// 不读取任何链接指向的文件。逐段使用刚才列出的实物判断，避免跨过别名后再用
// 上级路径走到原件。无法确定独立性时整次退出，既不裁掉依赖，也不发布半件作品。
function linkKind(root: string, file: string, links: Map<string, string>, sources: Map<string, BigIntStats>) {
  const reject = () => Object.assign(invalidEntry('Cannot keep this file link inside the copy'), { code: 'ECOPYLINK' })
  const seen = new Set<string>()
  const parts = [basename(file)]
  let dir = dirname(file)
  while (parts.length > 0) {
    const part = parts.pop()!
    if (!part || part === '.') continue
    if (part === '..') {
      if (dir === root) throw reject()
      dir = dirname(dir)
      continue
    }
    const child = join(dir, part)
    const info = sources.get(child)
    if (!info) throw reject()
    if (info.isSymbolicLink()) {
      const target = links.get(child)
      if (!target || seen.has(child) || isAbsolute(target) || target.includes('\uFFFD')) throw reject()
      seen.add(child)
      parts.push(...target.split(sep === '/' ? '/' : /[\\/]/u).reverse())
    } else if (info.isDirectory()) dir = child
    else {
      if (parts.length) throw reject()
      return 'file'
    }
  }
  return 'dir'
}

// Observe one version of every source, including directories. A later child addition,
// replacement or edit invalidates the whole copy, even while preparing its works.
async function copySelected(source: string, copy: string, selected: BigIntStats) {
  await verifySource(source, selected)
  const sources = new Map<string, BigIntStats>()
  const links = new Map<string, string>()
  const visit = async (from: string, to: string, info: BigIntStats, visible: boolean) => {
    sources.set(from, info)
    if (info.isDirectory()) {
      await mkdir(to)
      for (const name of await readdir(from)) {
        const file = join(from, name)
        await visit(file, join(to, name), await lstat(file, { bigint: true }), visible && projectFolderName(name))
      }
      if (visible && sources.get(join(from, '.noven.json'))?.isFile()) await copyThemeConnections(from, to)
    } else if (info.isFile()) await copyFile(from, to, constants.COPYFILE_EXCL)
    else if (info.isSymbolicLink()) links.set(from, await readlink(from))
    else throw invalidEntry('Cannot copy a special file')
  }
  await visit(source, copy, selected, true)
  for (const [file, target] of links) {
    const kind = linkKind(source, file, links, sources)
    await symlink(target, join(copy, relative(source, file)), kind)
  }
  return {
    sources,
    async verify() { for (const [file, before] of sources) await verifySource(file, before) },
  }
}

/**
 * [设计意图] 用户看见副本就能动手。先在同盘准备完整副本和排版，再交付真实名字。
 * 排版或装饰冲突只清理本次暂存。交付遇到重名只撤回自己刚写的记录，重新选名。
 * 原件变动即停，绝不回收已交付的文件或目录，避免误删别人刚写入的内容。
 * @param root Project under its write queue.
 * @param source Original checked path.
 * @param target Real destination directory outside the original.
 * @param authorize Recheck the grant after staging and before making the copy visible.
 * @param selected The object selected before resolving the destination.
 * @returns Actual path of the independent copy.
 */
export async function duplicateWithReferences(
  root: string, source: string, target: string, selected: BigIntStats, authorize?: () => Promise<void>,
): Promise<string> {
  return withProjectStage(target, 'copy', async (stage, check) => {
    const copy = join(stage, 'content')
    const { sources, verify } = await copySelected(source, copy, selected)
    const directory = selected.isDirectory()
    const ready = await lstat(copy, { bigint: true })
    for (let n = 1; ; n++) {
      const name = suffixedName(basename(source), ' 副本' + (n === 1 ? '' : ' ' + n), directory)
      const dest = join(target, name)
      if (await entryInfo(dest)) continue
      await check()
      const layout = await prepareSpatialCopy(root, source, dest, copy)
      const scene = await prepareSceneCopy(root, source, dest, copy, sources)
      await verify()
      await layout?.commit()
      try {
        await scene?.commit()
        if (scene || layout) await verify()
        await check()
        await moveProjectEntry(copy, dest, ready, authorize)
        return dest
      } catch (error) {
        try { await scene?.undo() } finally { await layout?.undo() }
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !await entryInfo(dest)) throw error
      }
    }
  })
}
