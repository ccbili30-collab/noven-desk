/** Relocation of whole project or managed work directories. */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { cp, lstat, mkdtemp, readdir, readlink, realpath, rm, rmdir } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { insideDirectory, moveProjectEntry, occupiedEntry, projectDirectoryId } from './project-files.ts'

interface DirectoryMove {
  /** Source still held until both copies pass their final comparison. */
  readonly copied?: boolean
  /** Called once the owning registry and related session records agree on the destination. */
  commit(): Promise<void>
  /** Restore the original location, without overwriting new work at either path. */
  rollback(): Promise<void>
}

// Cross-device only. Stream file bytes instead of loading assets into memory.
// A symlink contributes its target string, never the bytes outside the project.
async function digest(root: string): Promise<string> {
  const hash = createHash('sha256')
  const walk = async (path: string) => {
    const entry = await lstat(path)
    const name = relative(root, path)
    if (entry.isSymbolicLink()) {
      hash.update(JSON.stringify([name, 'link', await readlink(path)]))
    } else if (entry.isDirectory()) {
      hash.update(JSON.stringify([name, 'directory']))
      for (const child of (await readdir(path)).sort()) await walk(join(path, child))
    } else if (entry.isFile()) {
      hash.update(JSON.stringify([name, 'file', entry.size, entry.mode & 0o777]))
      for await (const chunk of createReadStream(path)) hash.update(chunk)
    } else throw new Error('项目里有不能跨磁盘搬动的特殊文件，已保留原目录。')
  }
  await walk(root)
  return hash.digest('hex')
}

async function identity(path: string) {
  const id = await projectDirectoryId(path)
  if (id === null) throw occupiedEntry()
  return id
}

const changed = () => new Error('搬移期间目录内容发生变化，已保留两处内容，请核对后再继续。')

/** Remove only a copy that is still exactly the directory this operation owns. */
async function discard(path: string, expected: string, signature: string) {
  if (await identity(path) !== expected || await digest(path) !== signature) throw changed()
  // Close the public name before the final check. Never remove a new arrival at the old path.
  const holder = await mkdtemp(join(dirname(path), '.noven-retire-'))
  const hidden = join(holder, 'directory')
  try {
    await moveProjectEntry(path, hidden)
    try {
      if (await identity(hidden) !== expected || await digest(hidden) !== signature) throw changed()
    } catch (error) {
      await moveProjectEntry(hidden, path).catch(() => { throw new Error('原件已保留在 ' + hidden) })
      throw error
    }
    // The public name has retired. A partial cleanup must never trigger removal of the complete destination.
    await rm(hidden, { recursive: true }).catch(error => {
      console.warn('noven-ledger: could not finish cleaning the retired directory', hidden, error)
    })
  } finally {
    await rmdir(holder).catch(() => undefined)
  }
}

/**
 * [设计意图] 项目和整份卡目录共用一条搬移路径。目标必须空缺，同盘改名，跨盘先复制再核对。
 * 登记完成后才交出原目录。失败只能撤销本轮仍能确认的副本，不得吞掉并发修改。
 * @param from Current directory with trusted parents.
 * @param to Unoccupied target in an existing directory.
 * @param expectedId Directory chosen before waiting for writers and preparing its layout.
 * @returns A staged move controlled by the owner of the registration.
 */
export async function stageDirectoryMove(from: string, to: string, expectedId?: string): Promise<DirectoryMove> {
  const source = await identity(from)
  if (expectedId !== undefined && expectedId !== source) throw occupiedEntry()
  if (insideDirectory(await realpath(from), await realpath(dirname(to)), true)) throw occupiedEntry()
  try {
    await moveProjectEntry(from, to)
    return {
      async commit() { if (await identity(to) !== source) throw changed() },
      async rollback() {
        if (await identity(to) !== source) throw changed()
        await moveProjectEntry(to, from)
      },
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
  }

  const signature = await digest(from)
  const stage = await mkdtemp(join(dirname(to), '.noven-transfer-'))
  const copy = join(stage, 'directory')
  try {
    await cp(from, copy, { recursive: true, force: false, errorOnExist: true, preserveTimestamps: true, verbatimSymlinks: true })
    if (await digest(copy) !== signature || await digest(from) !== signature || await identity(from) !== source) {
      throw new Error('跨磁盘复制核对失败，已保留原目录。')
    }
    const target = await identity(copy)
    await moveProjectEntry(copy, to)
    return {
      copied: true,
      async commit() {
        if (await identity(to) !== target || await digest(to) !== signature) throw changed()
        await discard(from, source, signature)
      },
      rollback: () => discard(to, target, signature),
    }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
