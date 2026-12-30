/** One host command surface for user and agent workspace actions. */
import { mkdir, readdir, rmdir } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import {
  assertMovableDirectory, checkedProjectEntry, checkedDirectory,
  workspaceParent, editDeclaration, invalidEntry, prepareChildChange,
  projectName, projectParts, readDeclaration, withProjectLock,
} from 'noven-ledger'
import {
  assertWorkspaceGrant, duplicateWithReferences, checkWorkspaceRequest, workspaceDefaults, type WorkspaceRequest, moveWithReferences,
} from 'noven-ledger/workspace'
import { createFurnishedTheme } from './create-furnished-theme.ts'
import { moveWithReceipt } from './move-receipts.ts'
import { avoidNesting, relocate } from './relocate.ts'
import { createDocument } from './create-document.ts'
import { changeTheme, createSpoke, reorderSpoke, setSpoke } from './theme-actions.ts'

const relativeName = (root: string, path: string) => relative(root, path).split(sep).join('/')

async function directory(root: string, parts: readonly string[]): Promise<string> {
  const parent = await workspaceParent(root, parts)
  return checkedDirectory(parent, parts.slice(-1))
}

async function runAction(root: string, body: Record<string, unknown>, request: WorkspaceRequest) {
  const { host } = request
  const authorize = request.authorized ? () => assertWorkspaceGrant(request) : undefined
  const op = body.op
  const parts = projectParts(op === 'move_into_folder' ? body.from :
    op === 'create_theme' && body.name !== undefined ? projectName(body.name) : body.path)
  const path = parts.join('/')
  const name = parts.at(-1)!
  const parent = await workspaceParent(root, parts, { parentId: body.parentId })
  const source = join(parent, name)
  if (op === 'create_document') return { path: relativeName(root, await createDocument(parent, name, body, authorize)) }
  if (op === 'create_dir') {
    if (authorize) await authorize()
    await mkdir(join(parent, projectName(name)))
    return { path }
  }
  if (op === 'create_spoke') return { path, ...await createSpoke(root, parent, name, authorize) }
  if (op === 'create_theme' || op === 'promote_theme' || op === 'demote_theme' || op === 'rename_theme') {
    if (op === 'create_theme') projectName(name)
    else await checkedProjectEntry(root, source, body.fileId)
    if (op === 'create_theme' && body.initial !== undefined) return createFurnishedTheme(root, parent, name, path, body, authorize)
    return changeTheme(root, parent, name, path, body, authorize)
  }
  const info = await checkedProjectEntry(root, source, body.fileId)
  if (op === 'reorder_spoke') return { path, ...await reorderSpoke(root, parent, name, body.before, authorize) }
  if (op === 'set_spoke') return { path, ...await setSpoke(root, parent, name, body.connected, authorize) }

  const isDir = info.isDirectory()
  if (op === 'present') {
    if (body.view !== 'hidden' && body.view !== 'file' && body.view !== 'tree') throw invalidEntry()
    const meta = await readDeclaration(root, parent)
    const view = { ...meta.view, [name]: body.view }
    if (body.view === 'file') delete view[name]
    await editDeclaration(meta, { view }, authorize)
    return { path, directory: isDir }
  }
  const targetDir = async (raw: unknown) => {
    const dest = raw === '' ? root : await directory(root, projectParts(raw))
    if (body.toDirId !== undefined) await checkedProjectEntry(root, dest, body.toDirId)
    return dest
  }
  if (op === 'duplicate') {
    const target = body.toDir === undefined ? parent : await targetDir(body.toDir)
    if (isDir) avoidNesting(source, target)
    return { path: relativeName(root, await duplicateWithReferences(root, source, target, info, authorize)), directory: isDir }
  }
  if (isDir) await assertMovableDirectory(source, host)
  if (op === 'rename' || op === 'move_into_folder') {
    const next = op === 'rename' ? projectName(body.name) : name
    const dest = join(op === 'rename' ? parent : await targetDir(body.toDir), next)
    const receipt = op === 'move_into_folder'
      ? await moveWithReceipt(root, source, dest, info, body, authorize)
      : await relocate(root, source, dest, info, undefined, authorize)
    const result = relativeName(root, dest)
    return { path: result, ...(isDir && { folderPath: result }), ...receipt }
  }
  if (op === 'demote_folder') {
    if (!isDir) throw invalidEntry()
    const target = body.toDir === undefined ? parent : await targetDir(body.toDir)
    avoidNesting(source, target)
    // A declaration, hidden asset or nested folder belongs to the user. Never discard it to unwrap a file.
    const [child, ...others] = await readdir(source, { withFileTypes: true })
    if (!others.length && child?.isFile() && !child.name.startsWith('.') && basename(child.name, extname(child.name)) === name) {
      const dest = join(target, child.name)
      await workspaceParent(root, projectParts(relativeName(root, dest)))
      const change = await prepareChildChange(root, parent, name)
      const file = join(source, child.name)
      await moveWithReferences(root, file, dest, async () => {
        // Only remove an empty wrapper after its last dependent write has succeeded.
        await change.commit()
        try { await rmdir(source) }
        catch (error) { await change.undo(); throw error }
      }, { unwrapped: true, col: body.col, row: body.row }, undefined, authorize)
      return { unwrapped: true, path: relativeName(root, dest) }
    }
    const dest = join(target, name)
    if (dest === source) await setSpoke(root, parent, name, false, authorize)
    else await relocate(root, source, dest, info, { unwrapped: false, col: body.col, row: body.row }, authorize)
    return { unwrapped: false, folderPath: relativeName(root, dest) }
  }
  if (op !== 'promote_to_folder') throw invalidEntry('Unknown folder operation')
  const target = body.targetParent === undefined ? parent : await targetDir(body.targetParent)
  const theme = (await readDeclaration(root, target)).theme?.enabled
  const leaf = isDir ? name : projectName(basename(name, extname(name)))
  const folder = join(target, leaf)
  if (isDir) {
    if (theme && (await readDeclaration(root, source)).theme?.enabled) throw invalidEntry('Nested themes are not spokes')
    await relocate(root, source, folder, info, undefined, authorize)
    try { if (theme) await setSpoke(root, target, leaf, true, authorize) }
    catch (error) { await relocate(root, folder, source, info); throw error }
    return { folderPath: relativeName(root, folder) }
  }
  await workspaceParent(root, projectParts(relativeName(root, folder)))
  if (authorize) await authorize()
  await mkdir(folder)
  const dest = join(folder, name)
  try {
    await relocate(root, source, dest, info, undefined, authorize)
    try { if (theme) await setSpoke(root, target, leaf, true, authorize) }
    catch (error) { await relocate(root, dest, source, info); throw error }
  } catch (error) {
    await rmdir(folder).catch(reason => { if (reason.code !== 'ENOTEMPTY') throw reason })
    throw error
  }
  return { folderPath: relativeName(root, folder), filePath: relativeName(root, dest) }
}

/**
 * [设计意图] 树、画布和两类执行者共用真实动作。按真实项目串行，等候期间授权可能失效。
 * 此队列只协调同一宿主。禁止额外永久删除入口，丢弃统一进项目废纸篓。
 * @param root Authorized root.
 * @param body Command, checked before dispatch.
 * @param request Recheck a short-lived tool grant after waiting.
 * @returns Only the outcome of the committed action.
 */
export async function applyFolderOp(root: string, body: Record<string, unknown>, request: WorkspaceRequest = {}) {
  return withProjectLock(root, async canonical => {
    const checked = await checkWorkspaceRequest(canonical, request)
    return runAction(canonical, workspaceDefaults(body, checked), request)
  })
}
