import { useState } from 'react'
import { previewKind } from 'noven-ledger/web-asset-type'
import { previewFor } from './engineering/api.ts'
/** Actions shared by directory rows, workbench tabs and stickers. Placement and content have separate commands. */
import { type WorkspaceEntry, type WorkspaceIndex, canHostTheme, leaf, parentDir } from 'noven-ledger/workspace-model'
import { askText, notifyUndo } from './ui/interact.tsx'
import { actionItem } from './ui/Actions.tsx'
import type { ActionName } from './ui/action-locales.ts'
import { Menu, glyph, type MenuItem, type MenuEntry } from './ui/primitives.tsx'
import { fmt, type ShellT } from './locales.ts'
import { workspaceIssue, folderOp } from './workspace-api.ts'
import { spatialBridge, spatialClipboard, type SpatialStickerPayload } from './canvas/spatial-bridge.ts'
import { copyPath } from './canvas/spatial-copy.ts'
import { spatialTrash } from './canvas/spatial-trash.ts'

export interface TreeMenuTarget {
  fileId: string | undefined
  kind: 'file' | 'dir' | 'web' | 'link'
  anchor?: HTMLElement | undefined
  x: number
  y: number
  path: string
  title: string
}

type DeskCommand = 'float' | 'open' | 'rename' | 'resetLabel' | 'lock' | 'cover' | 'clearCover' | 'resetFace' | 'reload' | 'clearLink' | 'promote' | 'locate' | 'duplicate' | 'discard'
interface Props {
  placementLocked?: boolean
  assistantAvailable: boolean
  sessionId: string | undefined
  tile?: SpatialStickerPayload | undefined
  run?: (command: DeskCommand) => void
  target: TreeMenuTarget
  index: WorkspaceIndex<WorkspaceEntry>
  root: string
  t: ShellT
  close: () => void
  refresh: () => void
  open: (path: string, title: string) => void
  hide: (path: string, hidden: boolean, fileId?: string) => void
}

/**
 * @param props Exact project and real entry selected by the user.
 * @returns The standard keyboard-accessible context menu.
 */
export function WorkspaceEntryMenu({ assistantAvailable, sessionId, target, tile, run, index, root, t, close, refresh, open, hide, placementLocked = false }: Props) {
  const [section, setSection] = useState<ActionName>()
  const { path, kind, title, fileId } = target
  const folder = kind === 'dir'
  const web = kind === 'web'
  const link = kind === 'link'
  const original = !web && !link
  if (original && (!fileId || fileId !== index.byPath.get(path)?.fileId)) return null
  const available = !tile?.unavailable
  const parent = parentDir(path)
  const theme = index.isTheme(path)
  const connected = !!index.spokeOf(parent, path)
  const commands = new Map<string, () => unknown>()
  const actions = new Map<ActionName, MenuItem>()
  function add(id: ActionName, run: () => unknown) {
    const disabled = placementLocked && placementActions.has(id)
    if (!disabled) commands.set(id, run)
    const item = actionItem(id, { disabled })
    actions.set(id, item)
  }
  const rename = async (display: boolean) => {
    const initial = display ? index.byPath.get(path)?.theme?.title || title : leaf(path)
    const name = await askText({
      title: t(display ? 'spatial.tree.displayName' : 'spatial.tree.realName'),
      initial, confirm: t('me.home.renameConfirm'), cancel: t('ui.cancel'),
    })
    if (!name || name === initial) return
    const result = await folderOp({ root }, display ? { op: 'rename_theme', path, fileId, title: name } : { op: 'rename', path, fileId, name })
    if (!display && result.path) spatialBridge.dispatch({ root, kind: 'relocated', from: path, to: result.path })
    refresh()
  }
  if (available) add(tile?.url ? 'external' : 'open', () => {
    if (tile && run) return run('open')
    if (folder) return spatialBridge.dispatch({ root, sessionId, kind: 'drillDownFolder', folderPath: path, fileId })
    open(path, title)
  })
  const entry = index.byPath.get(path)
  const linked = link && entry?.fileId && tile?.portalTarget?.fileId===entry.fileId
  const preview = available && !entry?.dir && (kind==='file' || linked) && previewKind(path) && previewFor(root)
  if (preview) {
    const changedAt = entry?.changedAt
    add('runPreview', () => preview({ file:path, ...(changedAt!==undefined && { changedAt }) }))
  }
  if (run && available && path) add('locate', () => spatialBridge.dispatch({ root, sessionId, kind: 'revealEntry', path }))
  if (run && available && (tile || connected)) {
    add('float', () => run('float'))
  }
  if (tile && run) {
    add(tile.locked ? 'unlock' : 'lock', () => run('lock'))
    if (available) {
      add('label', () => run('rename'))
      if (tile.displayTitle) add('resetLabel', () => run('resetLabel'))
      if (!tile.url) add('cover', () => run('cover'))
      if (tile.illustration) add('resetFace', () => run('resetFace'))
      else if (tile.coverUrl) add('clearCover', () => run('clearCover'))
      if (!folder) add('reload', () => run('reload'))
    }
  }
  if (folder && !theme && index.isTheme(parent)) {
    add(connected ? 'disconnect' : 'connect', async () => {
      await folderOp({ root }, { op: 'set_spoke', path, fileId, connected: !connected })
      refresh()
    })
  }
  if (original && index.canTogglePlacement(path)) {
    const listed = !index.byPath.get(path)?.treeOnly
    add(listed ? 'placement' : 'showOriginal', async () => {
      await folderOp({ root }, { op: 'present', path, fileId, view: listed ? 'tree' : 'file' })
      refresh()
    })
  }
  if (available) {
    const source = tile?.id ?? (folder ? 'dir-' : 'file-') + path
    if (!link) add(tile ? 'newLink' : 'link', () => {
      const placed = spatialBridge.dispatch({ root, sessionId, kind: 'placeLink', source, fileId })
      if (!placed) notifyUndo({ text: t('spatial.tree.offline') })
    })
    if (!link) {
      add('copy', async () => {
        if (web) return run?.('duplicate')
        await copyPath(root, { path, ...(fileId && { fileId }) })
        refresh()
      })
      add('clipboard', () => spatialClipboard.copy({ root, source, fileId }))
    }
    if (tile?.url) add('url', () => navigator.clipboard.writeText(tile.url!))
    else if (path) add('copyPath', () => navigator.clipboard.writeText(path))
    if (assistantAvailable && (path || tile?.url)) add('quote', () => spatialBridge.dispatch({ root, sessionId, kind: 'pinReference', ref: {
      ...(fileId && { fileId }), ...(tile && { stickerId: tile.id }),
      id: 'pin-' + kind + ':' + (tile?.id ?? path), root, label: title,
      ...(path ? { path } : {}), ...(folder ? { folderPath: path } : {}), ...(tile?.url ? { url: tile.url } : {}),
    } }))
  }
  if (link) add('remove', () => run?.('clearLink'))
  if (web) add('discard', () => run?.('discard'))
  if (original) {
    if (folder && canHostTheme(leaf(path))) {
      if (theme) add('display', () => rename(true))
      add(theme ? 'demote' : 'room', () => {
        if (tile && !theme && run) return run('promote')
        spatialBridge.dispatch({ root, sessionId, kind: theme ? 'demoteFolderTheme' : 'promoteFolderToTheme', folderPath: path, fileId })
      })
    }
    add('name', () => rename(false))
    add('hide', () => hide(path, true, fileId))
    add('discard', () => spatialTrash.trashEntries(root, [{ path, ...(fileId && { fileId }) }], title))
  }
  // Keep a single, keyboard-navigable surface even at the right edge of a narrow window.
  const items: MenuEntry[] = []
  const pages = new Map<string, ActionName>()
  function take(...ids: ActionName[]) {
    return ids.flatMap(id => actions.get(id) ?? [])
  }
  function group(id:ActionName, ...members:ActionName[]) {
    const rows = take(...members)
    if (!rows.length) return
    pages.set(id,id)
    if (section === id) items.push(actionItem('back'), { type:'separator',id:'top' }, ...rows)
    if (section) return
    if (rows.length === 1) items.push(...rows)
    else items.push(actionItem(id, {label:<span className="nv-entry-group">{actionItem(id).label}{glyph('right',14)}</span>}))
  }
  if (!section) items.push(...take('open','runPreview','external','locate','quote'))
  group('stickerGroup','label','resetLabel','cover','clearCover','resetFace','lock','unlock','reload')
  group('deskGroup','float','placement','showOriginal','connect','disconnect','room','demote')
  group('copyGroup','copy','clipboard','copyPath','url','link','newLink')
  group('fileGroup','display','name','hide')
  const danger = take('remove','discard')
  if (!section && danger.length) items.push({type:'separator',id:'danger'}, ...danger)
  return <Menu key={section ?? 'root'} open portal compact autoFocus anchor={null} anchorElement={target.anchor} getAnchorRect={() => target.anchor?.getBoundingClientRect() ?? new DOMRect(target.x, target.y, 0, 0)}
    items={items} onClose={close} onSelect={id => {
      if (id === 'back' || pages.has(id)) return setSection(pages.get(id))
      close()
      void Promise.resolve().then(() => commands.get(id)?.()).catch((reason: unknown) => {
        notifyUndo({ text: fmt(t, 'ui.receipt.failedReason', { name: title, reason: workspaceIssue(t, reason) }) })
      })
    }} />
}

// Some placements modify the real folder declaration directly, outside the desk frame.
const placementActions = new Set<ActionName>([
  'resetFace', 'placement', 'showOriginal', 'connect', 'disconnect', 'link', 'newLink', 'room', 'demote', 'hide',
])
