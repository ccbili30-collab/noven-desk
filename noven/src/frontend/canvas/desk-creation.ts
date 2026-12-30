/** [设计意图] 名称只决定新文件名。打开表单时的目录身份、原页签和落格不随浏览改变。 */
import { webSticker } from 'noven-ledger/workspace-board'
import { notifyUndo } from '../ui/interact.tsx'
import { insertTile, placePublished } from './desk-placement.ts'
import type { ProjectAddr } from '../project-address.ts'
import { createProjectDoc, safeFileStem } from '../create-note.ts'
import { fmt, type ShellT } from '../locales.ts'
import { workspaceIssue, folderOp } from '../workspace-api.ts'
import { type officialThemes, prepareTheme } from './preset-seeds.ts'
import { storeProjectImage } from './spatial-media.ts'
import type { openLayoutSession } from './layout-session.ts'
import type { SpatialHostPayload, SpatialActionMessage } from './spatial-bridge.ts'

export type Creation = Extract<
  SpatialActionMessage,
  { kind: 'createRealSticker' | 'createWebSticker' | 'createFolderCap' }
>
export type CreatePrompt = Extract<SpatialActionMessage, { kind: 'requestCreation' }> & { scope: string; replyText?: string | undefined }

type Desk = {
  t: ShellT
  root: string
  addr: ProjectAddr
  board: SpatialHostPayload
  layout: ReturnType<typeof openLayoutSession>
  packs: Awaited<ReturnType<typeof officialThemes>>
  has(path: string): boolean
  here(): boolean
  reload(): Promise<void>
  markCreated(path: string): void
  identified?(id: string): void
  created(): void
  startNote(path: string, title: string): void
  enter(room: string, cap?: string): void
}

async function media(root: string, value?: string) {
  if (!value) return undefined
  const url = await storeProjectImage(root, value)
  if (!url) throw new Error('Could not store theme artwork')
  return url
}

/** A missing message means that the disk operation completed. Errors stay beside the original input. */
export async function createInDesk(desk: Desk, action: Creation, replyText?: string): Promise<string | undefined> {
  const { t, root, addr, board, layout, here } = desk
  const stale = t('spatial.tree.reselect')
  if (!root || !here() || layout.get().status !== 'ready') return stale
  const name =
    action.kind === 'createFolderCap'
      ? action.name
      : action.kind === 'createWebSticker'
        ? action.url
        : action.title
  if (typeof name !== 'string' || !name.trim()) return stale
  let createdPath: string | undefined
  try {
    if (action.kind === 'createFolderCap') {
      const slug = name
        .trim()
        .replace(/[\p{Cc}\p{Cf}/\\:*?"<>|]/gu, '-')
        .replace(/^\.+|\.+$/gu, '')
        .slice(0, 64)
      const parent = board.folderPath
      if (
        !slug ||
        board.viewMode !== 'theme-room' ||
        !parent ||
        !board.folderId ||
        board.folderId !== action.parentId
      )
        return stale
      const path = parent + '/' + slug
      await layout.flush()
      if (!here()) return stale
      await folderOp(addr, { op: 'create_spoke', path, parentId: action.parentId })
      createdPath = path
      if (here()) desk.enter(parent, path)
      await desk.reload()
      return
    }
    const capId = action.capId ?? board.activeCap ?? board.caps[0]?.id ?? 'workspace-board'
    const cap = board.caps.find((c) => c.id === capId)
    const target = board.viewMode === 'project-home' ? '' : cap?.folderPath
    if (target === undefined || cap?.fileId !== action.parentId) return stale
    if (action.kind === 'createWebSticker') {
      const address = name.trim()
      const url = /^https?:\/\//iu.test(address) ? address : 'https://' + address
      const tile = webSticker('web-' + crypto.randomUUID(), url, action.title)
      if (!tile) return t('spatial.mod.invalidUrl')
      if (here()) desk.identified?.(tile.id)
      await insertTile(board, layout, capId, tile, action.col, action.row, board)
      return
    }
    const place = (path: string) => placePublished(board, layout, capId, path, action, addr, here, stale, {created:desk.identified})
    const title = name.trim().replace(/\s+/gu, ' ').slice(0, 120)
    const kind = action.createKind ?? 'doc'
    if (kind === 'folder' || kind === 'theme') {
      const path = (target ? target + '/' : '') + safeFileStem(title)
      if (desk.has(path)) return t('spatial.hall.taken')
      const prepared =
        kind === 'theme' && action.presetId
          ? await prepareTheme(
              desk.packs.find((pack) => pack.id === action.presetId),
              title,
              t,
              action.templateMode,
              action.alternate,
            )
          : undefined
      if (!here()) return stale
      const [avatar, sky] = await Promise.all([media(root, prepared?.avatar), media(root, prepared?.sky)])
      const spokes = prepared?.spokes ?? action.spokes?.filter(Boolean) ?? []
      if (prepared) await layout.flush()
      if (!here()) return stale
      await folderOp(
        addr,
        kind === 'theme'
          ? {
              op: 'create_theme',
              path,
              title,
              ...(avatar && { avatar }),
              ...(sky && { sky }),
              exclusive: true,
              ...(prepared && {
                initial: {
                  modules: prepared.modules,
                  ...(sky && { header: prepared.tall ? 'panorama' : 'wash' }),
                },
              }),
              ...(spokes.length ? { spokes } : {}),
              parentId: action.parentId,
            }
          : { op: 'create_dir', path, parentId: action.parentId },
      )
      createdPath = path
      if (!prepared) await place(path)
      if (prepared) desk.created()
      await desk.reload()
      if (kind === 'theme' && here())
        desk.enter(path, prepared?.spokes[0] ? path + '/' + prepared.spokes[0] : undefined)
      return
    }
    const path = await createProjectDoc(addr, target, action.parentId, replyText && kind === 'doc'
      ? { kind:'text', filename:safeFileStem(title)+'.md', content:replyText }
      : {
      kind: kind === 'html' ? 'page' : 'note',
      title,
    })
    createdPath = path
    if (!here()) return
    const firstNote = kind === 'doc' && !replyText && board.isEmptyHall
    if (!firstNote) await place(path)
    await desk.reload()
    if (firstNote && here()) desk.startNote(path, title)
  } catch (error) {
    // A committed file is never submitted again to fix a later layout failure.
    if (createdPath) {
      if (here()) {
        if (layout.get().status !== 'ready') desk.markCreated(createdPath)
        else notifyUndo({ text: fmt(t, 'spatial.layout.notPlaced', { path: createdPath }) })
      }
      await desk.reload().catch(() => undefined)
      return
    }
    // Avoid a second message only when this exact failure has a recoverable layout.
    if (action.kind === 'createWebSticker' && layout.reports(error)) return
    return fmt(t, 'ui.receipt.failedReason', { name, reason: workspaceIssue(t, error) })
  }
}
