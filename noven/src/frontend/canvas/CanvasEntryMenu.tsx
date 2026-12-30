import { workspaceIndex } from 'noven-ledger/workspace-model'
/** Resolve actions from the current board, never from path arguments supplied by a sticker. */
import type { ShellT } from '../locales.ts'
import { folderOp, type WorkspaceSnapshot } from '../workspace-api.ts'
import { WorkspaceEntryMenu, type TreeMenuTarget } from '../WorkspaceEntryMenu.tsx'
import { type SpatialHostPayload } from './spatial-bridge.ts'

export interface MenuSelection {
  root: string
  scope: string
  fileId: string | undefined
  capId: string
  id: string | undefined
  x: number
  y: number
}

interface Props {
  assistantAvailable: boolean
  sessionId: string | undefined
  menu: MenuSelection
  tree: WorkspaceSnapshot | undefined
  board: SpatialHostPayload
  t: ShellT
  frame: HTMLIFrameElement | null
  close: () => void
  open: (path: string, title: string) => void
  refresh: () => void
}

/**
 * @param props Parent frame, board and pointer position from a real sticker or tab.
 * @returns The same menu as the file tree with applicable presentation commands.
 */
export function CanvasEntryMenu({ menu, board, tree, t, frame, ...shared }: Props) {
  const { root, capId, id, scope } = menu
  const cap = board.caps.find(entry => entry.id === capId)
  if (!frame || board.scopeId !== scope || root !== board.projectRoot || !cap) return null
  const tile = id ? board.entitiesByCap[capId]?.find(entry => entry.id === id) : undefined
  if (id && !tile) return null
  const ref = tile?.unavailable ? undefined : tile?.portalTarget?.id
  const path = tile ? tile.path || tile.folderPath || (ref?.startsWith('file-') ? ref.slice(5) : ref?.startsWith('dir-') ? ref.slice(4) : '') : cap.folderPath
  const index = workspaceIndex(tree)
  const row = path ? index.byPath.get(path) : undefined
  if (!row && !tile?.isPortal && !tile?.url) return null
  const target: TreeMenuTarget = {
    fileId: menu.fileId, x: menu.x, y: menu.y, title: tile?.title ?? cap.label, path: path ?? '',
    kind: tile?.isPortal ? 'link' : tile?.url ? 'web' : row?.dir ? 'dir' : 'file',
  }
  return <WorkspaceEntryMenu {...shared} root={root} target={target} index={index} tile={tile} t={t}
    hide={async path => {
      await folderOp({ root }, { op: 'present', path, fileId: menu.fileId, view: 'hidden' })
      shared.refresh()
    }}
    run={command => frame.contentWindow?.postMessage({
      type: 'NOVEN_SPATIAL_ENTRY_COMMAND', command, projectRoot: root, scope, capId, id, fileId: menu.fileId,
    }, window.location.origin)}
  />
}
