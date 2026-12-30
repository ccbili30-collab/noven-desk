/**
 * [设计意图] 房间装饰属于原件。设置、管家、复制共用这里的原件判定、版本和写入。
 * 读取不改旧格式。提交前验证可重开，写入与撤回都核对上一版全文。
 * 画布或音乐包不能另外解释地址、吞掉未知字段或替外部改动签收。
 * @module noven-ledger/scene-storage
 */
import { mkdir, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { readDirMeta } from './directory-meta.ts'
import { workIdentity } from './document-identity.ts'
import { checkedDirectory, projectEntry, projectParts, readProjectText, replaceProjectText } from './project-files.ts'
import { ledgerDir } from './registry.ts'
import {
  emptySceneDocument, parseSceneDocument, sceneOwnerKey, upgradeAppearanceDocument, type SceneDocument,
} from './scene-document.ts'

/** Thrown when stored appearance JSON is unreadable but present. */
export class AppearanceStoreError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AppearanceStoreError'
  }
}

/**
 * [设计意图] 主题目录与文件的陈设跟随同一件原物。只接受树中的实际路径，
 * 不能通过同名、链接、旧前端回执或直接传入内部键，把装饰写给另一件作品。
 * @param project - The registered project directory.
 * @param path - Project-relative path of a room or file.
 * @returns Physical identity shared with the tree, or absence for a missing or invalid owner.
 */
export async function sceneOwner(project: string, path: string): Promise<{ id: string, key: string } | undefined> {
  try {
    const root = await realpath(project)
    const parts = projectParts(path)
    const name = parts.pop()!
    const entry = join(await checkedDirectory(root, parts), name)
    const found = await projectEntry(root, entry)
    if (!found) return
    const directory = found.info.isDirectory()
    if (directory && !(await readDirMeta(root, entry)).theme?.enabled) return
    const { id } = await workIdentity(found.physical)
    return { id, key: sceneOwnerKey(id, directory) }
  } catch (error) {
    if (!['EINVAL', 'ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    return
  }
}

function documentFrom(raw: string | null): SceneDocument {
  if (raw === null) return emptySceneDocument()
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch (error: unknown) {
    throw new AppearanceStoreError('appearance document is not valid JSON', { cause: error })
  }
  const current = parseSceneDocument(value)
  if (current !== undefined) return current
  const upgraded = upgradeAppearanceDocument(value)
  if (upgraded !== undefined) return upgraded
  throw new AppearanceStoreError('appearance document contains unsupported fields')
}

/**
 * Read and validate a scene before a conditional update or recovery.
 * @param root - Project under its normal write queue when committing.
 * @returns The original revision, one conditional replacement and rollback of an existing document.
 */
export async function readSceneSnapshot(root: string): Promise<{
  document: SceneDocument
  write(next: SceneDocument): Promise<SceneDocument>
  undo(): Promise<void>
}> {
  const path = join(await ledgerDir(root), 'appearance.json')
  const original = await readProjectText(path).catch(error => {
    throw new AppearanceStoreError('appearance file cannot be read', { cause: error })
  })
  const document = documentFrom(original)
  let written: string | undefined
  return {
    document,
    async write(next: SceneDocument) {
      const updated: SceneDocument = { ...next, version: 2, revision: document.revision + 1 }
      if (!parseSceneDocument(updated)) throw new AppearanceStoreError('scene cannot be reopened, previous settings preserved')
      const text = JSON.stringify(updated, null, 2) + '\n'
      await mkdir(dirname(path), { recursive: true })
      await replaceProjectText(path, original, text)
      written = text
      return updated
    },
    async undo() {
      if (written !== undefined && original !== null) await replaceProjectText(path, written, original)
    },
  }
}
