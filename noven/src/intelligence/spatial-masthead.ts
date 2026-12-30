/** Use the same room declarations and artwork overrides as the title and image pickers. */
import { open, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { storeDataUrlToMedia, changeProjectTitle, withProjectLock, workspaceInventory } from 'noven-ledger'
import {
  checkSubmittedWorkspace, checkWorkspaceRequest, workspaceDefaults, type WorkspaceRequest, readSpatialLayoutSnapshot, workspaceAction,
  writeSpatialLayoutJsonAtomic,
} from 'noven-ledger/workspace'
import { layoutStorageKey, WorkspaceIndex } from 'noven-ledger/workspace-model'
import { layoutRecord } from 'noven-ledger/workspace-board'

function projectRelative(root: string, path: string): string {
  const rel = relative(root, path)
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) || rel.split(sep).some(part => part.startsWith('.'))) {
    throw new Error('Expected a visible file inside the project')
  }
  return rel.split(sep).join('/')
}

async function projectFile(root: string, raw: string): Promise<string> {
  const file = await realpath(resolve(root, raw))
  projectRelative(root, file)
  if (!(await stat(file)).isFile()) throw new Error('Expected a project file')
  return file
}

async function readProjectImage(root: string, input: string): Promise<{ readonly imageBase64: string; readonly mediaType: string }> {
  const file = await projectFile(root, input)
  const ext = extname(file).slice(1).toLowerCase()
  if (!['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) throw new Error('Unsupported image format')
  const fd = await open(file, 'r')
  try {
    const limit = 8 * 1024 * 1024
    const size = (await fd.stat()).size
    if (!size || size > limit) throw new Error('Image exceeds size limit')
    const bytes = Buffer.alloc(size)
    const { bytesRead } = await fd.read(bytes, 0, size, 0)
    if (bytesRead !== size) throw new Error('Image changed while reading')
    const mediaType = `image/${ext === 'jpg' ? 'jpeg' : ext}`
    return { imageBase64: bytes.toString('base64'), mediaType }
  } finally { await fd.close() }
}

/**
 * [设计意图] 大厅只显示登记的项目名，天幕和头像属于具体主题。
 * 名字走真实改名操作。装饰只更新对应房间的图片，保留已有卡面和排版。
 * 两种记录不能一起原子提交，先校验所有输入，分步写入并明确报告部分完成。
 * 不给不存在、不可见或已取消的主题创建影子记录。
 * @param host Owning application.
 * @param project Authorized project directory.
 * @param input Exact room and requested fields.
 * @param request Live run permission.
 * @returns Fields written by the application.
 */
export async function updateMasthead(host: object, project: string, input: Record<string, unknown>, request: WorkspaceRequest) {
  if (request.refs?.length) request = { ...request, refs: await checkSubmittedWorkspace(project, request.refs, host) }
  input = workspaceDefaults(input, request)
  const { authorized } = request
  const room = input.room ?? ''
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  if (typeof room !== 'string' || (input.title !== undefined && (!title || title.length > 80))) throw new Error('Invalid room or title')
  const check = () => { if (!authorized?.()) throw new Error('Bridge authorization ended') }
  const changes: Record<string, string> = {}
  for (const [key, clear, file] of [['sky', input.clearSky, input.skyImagePath], ['avatar', input.clearAvatar, input.avatarImagePath]] as const) {
    if (clear !== undefined && typeof clear !== 'boolean') throw new Error('Invalid clear flag')
    if (clear !== true && file === undefined) continue
    if (!room) throw new Error('Choose a theme for artwork')
    if (clear === true && file === undefined) changes[key] = '__none__'
    else if (clear !== true && typeof file === 'string' && file.trim()) {
      check()
      const image = await readProjectImage(project, file)
      changes[key] = 'data:' + image.mediaType + ';base64,' + image.imageBase64
    } else throw new Error('Specify one image or clear it')
  }
  const updated = Object.keys(changes)
  if (!updated.length && !title) throw new Error('No masthead fields supplied')
  check()
  if (room && !(new WorkspaceIndex(await workspaceInventory(project))).isTheme(room)) throw new Error('Unknown theme')
  if (title) {
    check()
    if (room) await workspaceAction(host, project, { op: 'rename_theme', path: room, title }, request)
    else await changeProjectTitle(host, project, title, check)
  }
  if (updated.length) {
    try {
      await withProjectLock(project, async root => {
        await checkWorkspaceRequest(root, request)
        if (root !== project || !(new WorkspaceIndex(await workspaceInventory(root))).isTheme(room)) throw new Error('Room unavailable')
        const { raw, store } = await readSpatialLayoutSnapshot(root)
        const key = layoutStorageKey(store, 'noven.sp3.media:dir:' + room)
        const media = { ...layoutRecord(store[key]) }
        for (const [field, data] of Object.entries(changes)) {
          check()
          const url = data === '__none__' ? data : (await storeDataUrlToMedia(root, data))?.url
          if (!url) throw new Error('Image could not be stored')
          media[field] = url
        }
        check()
        store[key] = media
        await writeSpatialLayoutJsonAtomic(root, store, raw, check)
      })
    } catch (error) {
      if (title) throw new Error('Title saved, artwork not updated', { cause: error })
      throw error
    }
  }
  if (title) updated.push('title')
  return { status: 'saved', room, updated }
}
