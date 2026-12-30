/** Explicit room actions. The caller holds the authorized project's write queue. */
import { mkdir, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  checkedDirectory, deskCandidates, editDeclaration, entryInfo, invalidEntry, occupiedEntry, projectDirectoryId, projectName, readDeclaration, type AuthorizePublication,
} from 'noven-ledger'
import { canHostTheme, spokeNames, type FolderThemeMeta } from 'noven-ledger/workspace-model'

/** @returns Validated optional display text. Never persist a shortened name or a partial image. */
function display(value: unknown, limit: number): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) throw invalidEntry()
  return value.trim()
}

function themeStyle(body: Record<string, unknown>): Partial<FolderThemeMeta> {
  const title = display(body.title, 80)
  const sky = display(body.sky, 2048)
  const avatar = display(body.avatar, 2048)
  if ([sky, avatar].some(v => v && /^(data|javascript):/iu.test(v))) throw invalidEntry()
  return { ...(title ? { title } : {}), ...(sky ? { sky } : {}), ...(avatar ? { avatar } : {}) }
}

/**
 * [设计意图] 房间自身承载尾页，手动新建或首次挂牌保留全部原件，只创建点名的目录。预设按模板声明的工作台起步，重开与改名保留选择。
 * 先检查全部名字和已存在的目录，最后写门牌，失败仅撤回本次新建且仍为空的目录。
 * 文件系统没有跨目录事务，已被别人使用的目录必须留下。任何回执都须核对实物。
 * @param root Project owning the room.
 * @param parent Checked parent.
 * @param leaf Theme directory name.
 * @param path Exact relative path.
 * @param body Parsed action from the shared directory service.
 */
export async function changeTheme(root: string, parent: string, leaf: string, path: string, body: Record<string, unknown>, authorize?: AuthorizePublication) {
  if (!canHostTheme(leaf)) throw invalidEntry()
  const create = body.op === 'create_theme'
  const style = themeStyle(body)
  const requested = body.spokes ?? []
  if (!Array.isArray(requested) || (!create && requested.length)) throw invalidEntry()
  const additions = requested.map(projectName)
  const dir = join(parent, leaf)
  const created: { target: string; id: string }[] = []
  const make = async (target: string) => {
    if (authorize) await authorize()
    await mkdir(target)
    const id = await projectDirectoryId(target)
    if (!id) throw occupiedEntry()
    created.push({ target, id })
  }
  try {
    const exists = await entryInfo(dir)
    if (!exists && create) await make(dir)
    else await checkedDirectory(parent, [leaf])
    const base = await readDeclaration(root, dir)
    if (create && exists && (!base.theme?.enabled || body.exclusive === true)) throw occupiedEntry()
    let theme: FolderThemeMeta
    if (body.op === 'demote_theme' || body.op === 'rename_theme') {
      if (!base.theme?.enabled) throw invalidEntry('Not a theme')
      if (body.op === 'demote_theme') theme = { ...base.theme, enabled: false }
      else {
        if (!style.title) throw invalidEntry()
        theme = { ...base.theme, title: style.title }
      }
    } else {
      const declaration = { ...base.theme, enabled: true }
      const spokes = [...new Set([...spokeNames(declaration), ...additions])]
      theme = { ...declaration, ...(create && exists ? {} : style), spokes }
      const required = new Set(additions)
      const missing: string[] = []
      for (const name of required) {
        const target = join(dir, name)
        const info = await entryInfo(target)
        if (info && !info.isDirectory()) throw invalidEntry()
        if (info && (await readDeclaration(root, target)).theme?.enabled) throw invalidEntry()
        if (!info) missing.push(target)
      }
      for (const target of missing) await make(target)
    }
    // 先核对实际可用的工作台。改名失败时不能把新名字提前写进门牌。
    const spokes: string[] = []
    if (theme.enabled) {
      const available = await deskCandidates(root, dir, base.view)
      const visible = new Set(available)
      for (const name of spokeNames(theme, available)) if (visible.has(name)) spokes.push(name)
      if (additions.some(n => !spokes.includes(n))) throw invalidEntry('Missing workspace directory')
    }
    await editDeclaration(base, { theme }, authorize)
    return { path, theme, spokes, onDisk: true }
  } catch (error) {
    for (const { target, id } of created.reverse()) {
      if (await projectDirectoryId(target).catch(() => null) !== id) continue
      await rmdir(target).catch(reason => {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(reason.code)) throw reason
      })
    }
    throw error
  }
}

/** @param parent Checked theme folder. @param leaf One immediate child. @param connected Desired visible membership. */
export async function setSpoke(root: string, parent: string, leaf: string, connected: unknown, authorize?: AuthorizePublication) {
  if (typeof connected !== 'boolean') throw invalidEntry()
  const base = await readDeclaration(root, parent)
  if (!base.theme?.enabled) throw invalidEntry('Not a theme')
  const dir = await checkedDirectory(parent, [leaf])
  if (connected && (await readDeclaration(root, dir)).theme?.enabled) throw invalidEntry('A theme is not a spoke')
  const available = await deskCandidates(root, parent, base.view)
  const omitted = new Set(base.theme.omittedSpokes)
  const order = new Set(spokeNames(base.theme, available.filter(name => name !== leaf)))
  if (connected) {
    omitted.delete(leaf)
    order.add(leaf)
  } else {
    omitted.add(leaf)
    order.delete(leaf)
  }
  const spokes = [...order]
  await editDeclaration(base, { theme: { spokes, omittedSpokes: [...omitted] } }, authorize)
  return { connected, spokes }
}

/**
 * Move one connected desk while retaining hidden or temporarily unavailable siblings.
 * @param parent Checked room.
 * @param leaf Existing connected child desk.
 * @param before Next sibling at release or null for the end.
 * @returns Updated names in the same declaration read by the tree and canvas.
 */
export async function reorderSpoke(root: string, parent: string, leaf: string, before: unknown, authorize?: AuthorizePublication) {
  const base = await readDeclaration(root, parent)
  if (!base.theme?.enabled) throw invalidEntry()
  const spokes = spokeNames(base.theme, await deskCandidates(root, parent, base.view))
  const position = spokes.indexOf(leaf)
  if (position < 0) throw invalidEntry()
  spokes.splice(position, 1)
  const target = before === null ? spokes.length : typeof before === 'string' ? spokes.indexOf(before) : -1
  if (target < 0) throw invalidEntry()
  spokes.splice(target, 0, leaf)
  if (position !== target) await editDeclaration(base, { theme: { spokes } }, authorize)
  return { spokes }
}

/** @param parent Checked room. @param leaf A new workbench directory requested from the room. */
export async function createSpoke(root: string, parent: string, leaf: string, authorize?: AuthorizePublication) {
  if (!(await readDeclaration(root, parent)).theme?.enabled) throw invalidEntry()
  const dir = join(parent, projectName(leaf))
  if (authorize) await authorize()
  await mkdir(dir)
  try { return await setSpoke(root, parent, leaf, true, authorize) }
  catch (error) {
    await rmdir(dir).catch(reason => { if (reason.code !== 'ENOTEMPTY') throw reason })
    throw error
  }
}
