import type { WorkspaceEntry, WorkspaceIndex } from 'noven-ledger/workspace-model'
import type { ShellT } from '../locales.ts'
import { folderOp } from '../workspace-api.ts'
import { canMoveTo, folderLabels, moveLabel } from './folder-target.ts'
import { placementFailure } from './LayoutNotice.tsx'
import type { LayoutSession } from './layout-session.ts'
import { moveOriginal } from './move-original.ts'
import { spatialBridge } from './spatial-bridge.ts'
import { spatialPhysics, type SpatialEntityPayload } from './spatial-physics.ts'

interface Desk {
  root: string
  index: WorkspaceIndex<WorkspaceEntry>
  layout: LayoutSession
  reload: () => Promise<void>
  t: ShellT
}

/**
 * [设计意图] 文件树接住同一张贴纸。明确指向另一个真实目录才搬家，回到树上收起
 * 原桌面的入口，链接只定位原件。松手时重新命中可见行，不能穿过弹层或借同名替代品移动。
 */
export function registerTreeDrop(desk: Desk) {
  const { root, index, layout, reload, t } = desk
  let marked: HTMLElement | undefined
  const treeAt = (x: number, y: number) => {
    const hit = document.elementFromPoint(x, y)
    const tree = hit?.closest<HTMLElement>('.nv-stree-scroll')
    if (!tree || tree.dataset.projectRoot !== root || tree.closest('[inert]')) return
    const row = hit?.closest<HTMLElement>('.nv-stree-row') ?? undefined
    if (row && !row.dataset.entryPath) return
    return { tree, row }
  }

  function resolve(entity: SpatialEntityPayload, point: { x: number; y: number }) {
    const hit = treeAt(point.x, point.y)
    const path = entity.isPortal ? entity.portalTarget?.id.replace(/^(dir|file)-/, '')
      : entity.folderPath || entity.filePath || entity.path
    const id = entity.isPortal ? entity.portalTarget?.fileId : entity.fileId
    if (!hit || !path || !id || index.byPath.get(path)?.fileId !== id) return
    const row = hit.row
    const target = row?.dataset.entryPath
    const item = target && index.byPath.get(target)
    if (row && (!item || item.fileId !== row.dataset.entryId)) return
    if (!entity.isPortal && row && item && item.dir && item.fileId && path !== item.path) {
      const { path: toDir, fileId: toDirId } = item
      return {
        label: moveLabel(path, toDir, folderLabels(t)),
        mark: canMoveTo(path, toDir) ? row : undefined,
        async apply() {
          if (!canMoveTo(path, toDir)) return
          await layout.flush()
          await moveOriginal({ root, from: path, fileId: id, toDir, toDirId }, desk)
        },
      }
    }
    if (entity.sourceZoneId === 'tree') return
    const stow = (!row || target === path) && !entity.isPortal && index.canTogglePlacement(path)
      && entity.stickerId === (entity.folderPath ? 'dir-' : 'file-') + path
    return {
      label: t(stow ? 'spatial.tree.treeOnly' : 'spatial.menu.locate'),
      mark: target === path ? row : undefined,
      async apply() {
        if (stow) {
          await layout.flush()
          await folderOp({ root }, { op: 'present', path, fileId: id, view: 'tree' })
          await reload()
        }
        spatialBridge.dispatch({ root, kind: 'revealEntry', path })
      },
    }
  }

  return spatialPhysics.registerDropZone({
    id: 'tree',
    kind: 'tree',
    fieldRadius: 0,
    inhaleMargin: 0,
    accepts: (entity) => entity.root === root && layout.get().status === 'ready'
      && !!(entity.fileId || entity.portalTarget?.fileId) && (entity.entries?.length ?? 0) <= 1,
    getRect: (x, y) => treeAt(x, y)?.tree.getBoundingClientRect() ?? null,
    onFieldUpdate(entity, hit) {
      const preview = entity && hit?.inside ? resolve(entity, hit.point) : undefined
      if (marked !== preview?.mark) {
        marked?.classList.remove('folder-drop-hot')
        marked = preview?.mark
        marked?.classList.add('folder-drop-hot')
      }
      return preview?.label
    },
    onDrop(entity, point) {
      const landing = resolve(entity, point)
      if (landing) void landing.apply().catch(placementFailure(layout, t, entity.label))
      return true
    },
  })
}
