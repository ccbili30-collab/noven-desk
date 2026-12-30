/**
 * [设计意图] 排版与房间只引用素材，图片、配乐和入场影片由同一个项目目录保存。上传前核实已有文件，
 * 只新增缺少的内容。同名不同图不覆盖，不因打开或展示旧排版而补写任何东西。
 */
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readdir, realpath, type FileHandle } from 'node:fs/promises'
import { join, relative, sep, isAbsolute } from 'node:path'
import { workIdentity } from './document-identity.ts'
import { locateWorkspaceEntry, type WorkspaceFile } from './workspace-model.ts'
import { workspaceInventory } from './workspace-inventory.ts'
import { workspaceParent } from './workspace-parent.ts'
import { checkedDirectory, createProjectBytes, invalidEntry, occupiedEntry, projectEntry, projectParts } from './project-files.ts'
import { withProjectLock } from './project-mutations.ts'

const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i
const SAFE_MEDIA_FILE_RE = /^[a-f0-9]{12}\.(png|jpg|jpeg|webp|gif)$/i

function mediaUrlFor(projectDir: string, file: string): string {
  return `api/noven-spatial/media?projectDir=${encodeURIComponent(projectDir)}&file=${encodeURIComponent(file)}`
}

/**
 * Read an embedded image for an explicit upload.
 * @returns The supported image format and decoded bytes, without writing a file.
 * @param dataUrl - Encoded image submitted by the author.
 */
export function decodeProjectImage(dataUrl: string): { ext: string; buf: Buffer<ArrayBuffer> } | null {
  const m = DATA_URL_RE.exec(dataUrl.trim())
  if (!m?.[1] || !m[2]) return null
  const format = m[1].toLowerCase()
  const ext = format === 'jpeg' ? 'jpg' : format
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
  if (buf.length === 0) return null
  return { ext, buf }
}

const media = ['.noven', 'media']
const formerAppearance = ['.noven', 'appearance']
const storedMedia = /^[a-f0-9]{12}\.(?:png|jpg|jpeg|webp|gif|mp3|wav|ogg|mp4|mov|m4v|webm)$/iu

/**
 * [设计意图] 素材选择器只看项目树里的文件与确实上传过的素材。保留旧位置的文件，
 * 不把私有目录下的废纸篓、旧作品、临时文件或依赖列为房间素材。
 * @param root Current project.
 * @returns Project-relative names. The caller decides which media types to offer.
 */
export async function projectMediaPaths(root: string): Promise<string[]> {
  const paths = (await workspaceInventory(root)).flatMap(row => row.dir || row.hidden ? [] : [row.path])
  for (const parts of [media, formerAppearance]) {
    const dir = await checkedDirectory(root, parts).catch(error => {
      if (!['ENOENT', 'EINVAL'].includes(error.code)) throw error
    })
    if (!dir) continue
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('.') || (parts === media && !storedMedia.test(entry.name))) continue
      paths.push([...parts, entry.name].join('/'))
    }
  }
  return paths
}

/**
 * Check the requested path and keep the same file open for identification and playback.
 * @param project Directory of the authorized project.
 * @param path A project file or a specific uploaded asset.
 * @param read Read only the required bytes from the checked handle.
 * @returns The result of the read. Stale, shared or linked entries are rejected.
 */
export async function withProjectMedia<T>(project: string, path: string,
  read: (handle: FileHandle, size: number, file: WorkspaceFile) => Promise<T>): Promise<T> {
  const root = await realpath(project)
  const clean = isAbsolute(path) ? relative(root, path).split(sep).join('/') : path
  const parts = clean.split('/')
  const name = parts.at(-1)
  if (!name) throw invalidEntry()
  const upload = parts.length === 3 && parts[0] === '.noven' &&
    (parts[1] === 'appearance' || (parts[1] === 'media' && storedMedia.test(name)))
  if (upload) projectParts(name)
  const dir = upload ? await checkedDirectory(root, parts.slice(0, -1)) : await workspaceParent(root, projectParts(clean))
  const full = join(dir, name)
  const item = await projectEntry(root, full)
  if (!item) throw Object.assign(new Error('Project media missing'), { code: 'ENOENT' })
  if (!item.info.isFile() || item.info.nlink !== 1n) throw invalidEntry('Invalid project media')
  const handle = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const current = await handle.stat({ bigint: true })
    if (current.ino !== item.info.ino || current.dev !== item.info.dev || current.nlink !== 1n) throw occupiedEntry()
    const file = upload ? { path: clean } : { path: clean, fileId: (await workIdentity(item.physical)).id }
    return await read(handle, Number(current.size), file)
  } finally { await handle.close() }
}

/**
 * [设计意图] 用户选择项目里的音乐或图片时，房间沿用贴纸的原件规则。先核实上次的路径，
 * 只有原件不在这里才共用一次项目清单找回。历史设置没有编号时不猜另一份同名文件。
 * @param root Authorized project.
 * @returns A resolver for a single reading of the active room.
 */
export function mediaLocator(root: string): (file: WorkspaceFile) => Promise<WorkspaceFile> {
  const found = new Map<string, Promise<WorkspaceFile>>()
  let inventory: ReturnType<typeof workspaceInventory> | undefined
  async function locate(file: WorkspaceFile) {
    const here = await withProjectMedia(root, file.path, async (_handle, _size, current) => current)
      .catch(() => undefined)
    if (here?.fileId === file.fileId) return file
    const rows = await (inventory ??= workspaceInventory(root, { identities: true }))
    return locateWorkspaceEntry(file, rows)
  }
  return (file: WorkspaceFile): Promise<WorkspaceFile> => {
    if (!file.fileId) return Promise.resolve(file)
    const key = JSON.stringify([file.fileId, file.path])
    const pending = found.get(key)
    if (pending) return pending
    const result = locate(file)
    found.set(key, result)
    return result
  }
}

/**
 * Read one regular project image from its actual checked directory.
 * @param root - Authorized project directory.
 * @param file - Project-relative image address.
 * @returns The verified file contents.
 */
export async function readProjectImage(root: string, file: string): Promise<Buffer<ArrayBuffer>> {
  if (!SAFE_MEDIA_FILE_RE.test(file)) throw invalidEntry()
  return withProjectMedia(root, media.join('/') + '/' + file, handle => handle.readFile())
}

async function putMedia(root: string, file: string, bytes: Uint8Array) {
  if (!storedMedia.test(file)) throw invalidEntry()
  const dest = join(await checkedDirectory(root, media, true), file)
  try { await createProjectBytes(dest, bytes) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    const same = await withProjectMedia(root, [...media, file].join('/'), async (handle, size) =>
      size === bytes.byteLength && (await handle.readFile()).equals(bytes))
    if (!same) throw occupiedEntry()
  }
}

/**
 * Store media after the caller verifies the format. Existing files are reused only on a byte match.
 * @param projectDir Authorized project.
 * @param ext Extension including the leading dot.
 * @param bytes Accepted bytes.
 * @returns A single project-relative address shared by room settings and stickers.
 */
export async function storeProjectMedia(projectDir: string, ext: string, bytes: Uint8Array): Promise<{ root: string; file: string; path: string }> {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const file = hash + ext
  return withProjectLock(projectDir, async root => {
    await putMedia(root, file, bytes)
    return { root, file, path: [...media, file].join('/') }
  })
}

/**
 * Store an explicitly submitted picture without updating any layout.
 * @param projectDir - Authorized project directory.
 * @param dataUrl - Encoded image from the current upload.
 * @returns Saved filename and display address, or null for unsupported data.
 */
export async function storeDataUrlToMedia(projectDir: string, dataUrl: string): Promise<{ file: string; url: string } | null> {
  const image = decodeProjectImage(dataUrl)
  if (!image) return null
  const { root, file } = await storeProjectMedia(projectDir, '.' + image.ext, image.buf)
  return { file, url: mediaUrlFor(root, file) }
}
