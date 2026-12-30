import { workspaceIndex } from 'noven-ledger/workspace-model'
/** Both the tree and the glass layer release onto a real desk in the same project. */
import { useEffect, type RefObject } from 'react'
import { canMoveTo,folderLabels,moveLabel } from './folder-target.ts'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import { fmt, type ShellT } from '../locales.ts'
import { placementFailure } from './LayoutNotice.tsx'
import {moveOriginal} from './move-original.ts'
import type { SpatialHostPayload } from './spatial-bridge.ts'
import { acceptsTrash, exceedsTrashLimit, spatialPhysics, type SpatialEntityPayload } from './spatial-physics.ts'
import {trashHit} from './trash-hit.ts'
import { spatialTrash } from './spatial-trash.ts'
import type { LayoutSession } from './layout-session.ts'
import { registerTreeDrop } from './tree-drop.ts'
import { placeOriginal } from './desk-placement.ts'
import { placementKey, transferSticker, spatialGrid } from 'noven-ledger/workspace-board'

interface Props {
  frame: RefObject<HTMLIFrameElement>
  root?: string
  ready: boolean
  payload: RefObject<SpatialHostPayload>
  tree: WorkspaceSnapshot | undefined
  layout: LayoutSession
  reload: () => Promise<void>
  t: ShellT
}

function destination(frame: HTMLIFrameElement, payload: SpatialHostPayload, point: { x: number; y: number }) {
  const bounds = frame.getBoundingClientRect()
  const doc = frame.contentDocument
  if (!doc) return
  const hit = doc.elementFromPoint(point.x - bounds.left, point.y - bounds.top)
  const tab = hit?.closest<HTMLElement>('.capsule')
  const active = doc.querySelector<HTMLElement>('.capsule.active')
  const id = (tab ?? active)?.dataset.capId ?? payload.activeCap
  const cap = payload.caps.find((item) => item.id === id)
  if (!cap) return
  const hovered = hit?.closest<HTMLElement>('.sticker')?.dataset.id
  const tile = payload.entitiesByCap[cap.id]?.find((item) => item.id === hovered)
  const open = hit?.closest<HTMLElement>('.fd-item[data-folder-id],.fd-drawer')
  const folder = open?.dataset.folderPath || tile?.folderPath
  const folderId = open?.dataset.folderId || hit?.closest<HTMLElement>('.sticker')?.dataset.folderId
  if (folder && !folderId) return
  if(hit?.closest('#trash-board,#trash-btn'))return
  const surface = doc.getElementById('grid-board')
  if (!surface || (!folder && !tab && !hit?.closest('#desktop,#stage-wrap'))) return
  if (!folder && !tab && hit?.closest('#masthead,#spoke,.search-pop,.free-layer,#hall-starter')) return
  const rect = surface.getBoundingClientRect()
  const step = (surface.clientWidth + spatialGrid.gap) / spatialGrid.columns
  const col = (point.x - bounds.left - rect.left) / step
  // The first deliberate placement uses the full grid. The automatic view's top
  // inset is presentation only and does not become part of the saved coordinates.
  const inset = surface.parentElement?.classList.contains('fit-room') ? Math.max(0, surface.offsetTop - 10) : 0
  const row = (point.y - bounds.top - rect.top + inset) / step
  if (!tab && !folder && row < 0) return
  return {
    folder,
    folderId,
    scope: payload.scopeId,
    cap: cap.id,
    ...(tab ? {} : { col, row }),
    highlight: open ?? (folder ? hit?.closest('.sticker') : tab),
  }
}

function liftedKeys(entity: SpatialEntityPayload) {
  if (entity.originKey) return [entity.originKey]
  if (entity.entries?.length) {
    return entity.entries.flatMap((row) =>
      row.fileId ? [placementKey({ id: row.path, fileId: row.fileId })] : [],
    )
  }
  return [
    placementKey({
      id: entity.stickerId ?? entity.id,
      ...(entity.fileId && { fileId: entity.fileId }),
      ...(entity.isPortal && { isPortal: true }),
    }),
  ]
}

/**
 * [设计意图] 页签、抽屉和网格按松手时的可见目标判断，来源则固定在拎起时。
 * 拎走后只隐藏这一份，玻璃层关闭自动归位。空白处按工作台摆放，只有明确命中文件夹才移动原件。
 * 缺少目标或项目不匹配时不写盘，不把未知位置默认为项目根。
 * @param props Current project and visible board.
 */
export function useCanvasDrops({ frame, ready, root, payload, tree, layout, reload, t }: Props) {
  useEffect(() => {
    const iframe = frame.current
    if (!ready || !iframe || !root) return
    let last: string | undefined
    const sync = () => {
      const bodies = spatialPhysics.getBodies().filter((body) => body.entity.root === root)
      const moving = bodies.filter((body) => body.state === 'airborne')
      iframe.style.pointerEvents = moving.some((body) => body.entity.sourceZoneId !== 'canvas-grid') ? 'none' : ''
      iframe.contentDocument?.getElementById('trash-btn')?.classList.toggle('drag-reveal', moving.length > 0)
      const keys = bodies.flatMap((body) => (body.entity.sourceZoneId === 'tree' ? [] : liftedKeys(body.entity)))
      const value = JSON.stringify(keys)
      if (value !== last) {
        last = value
        iframe.contentWindow?.postMessage(
          { type: 'NOVEN_SPATIAL_HOST_LIFTED', projectRoot: root, keys },
          window.location.origin,
        )
      }
    }
    sync()
    const off = spatialPhysics.subscribe(sync)
    return () => {
      off()
      iframe.style.pointerEvents = ''
    }
  }, [frame, ready, root])

  useEffect(() => {
    if (!root || !ready) return
    const index = workspaceIndex(tree)
    // A lifted tree row sets pointer-events:none on the iframe so the common plane
    // receives motion. The actual host must still be the front surface under the pointer.
    function visibleAt(x:number,y:number){
      const canvas=frame.current
      if(!canvas||canvas.closest('[inert]')||!canvas.checkVisibility({visibilityProperty:true}))return false
      const hit=canvas.ownerDocument.elementFromPoint(x,y)
      return !!hit&&(hit===canvas||hit===canvas.parentElement||hit===canvas.closest('.nv-room'))
    }
    const offTree = registerTreeDrop({ root, index, layout, reload, t })
    const offTrash = spatialPhysics.registerDropZone({
      id: 'canvas-trash',visibleAt,
      kind:'trash',
      fieldRadius:0,
      inhaleMargin:0,
      getRect:(x,y)=>{
        const canvas=frame.current
        const doc=canvas?.contentDocument
        if(!canvas||!doc)return null
        const ir=canvas.getBoundingClientRect()
        const r=trashHit(doc,x-ir.left,y-ir.top)?.getBoundingClientRect()
        return r?new DOMRect(ir.left+r.left,ir.top+r.top,r.width,r.height):null
      },
      accepts: (entity) => acceptsTrash(root, entity),
      onFieldUpdate: (entity, hit) => {
        const doc = frame.current?.contentDocument
        const ir=frame.current?.getBoundingClientRect()
        const target=doc&&hit&&ir&&!exceedsTrashLimit(entity)?trashHit(doc,hit.point.x-ir.left,hit.point.y-ir.top):null
        for(const id of ['trash-btn','trash-board'])doc?.getElementById(id)?.classList.toggle('drop-hot',id===target?.id)
        if(hit?.inhaled)return t('spatial.trash.discard')
      },
      onDrop: (entity) => {
        if (!acceptsTrash(root, entity) || exceedsTrashLimit(entity)) return false
        void spatialTrash.discardEntity(entity)
        return true
      },
    })
    let highlighted: Element | null = null
    const highlight = (node?: Element | null) => {
      if (highlighted === node) return
      highlighted?.classList.remove('folder-drop-hot')
      highlighted = node ?? null
      highlighted?.classList.add('folder-drop-hot')
    }
    const offBoard = spatialPhysics.registerDropZone({
      id: 'canvas-grid',visibleAt,
      kind: 'canvas-grid',
      fieldRadius: 80,
      inhaleMargin: 0,
      getRect: () => frame.current?.getBoundingClientRect() ?? null,
      accepts: (entity) => root === entity.root && (entity.entries?.length ?? 0) <= 1,
      onFieldUpdate: (entity, hit) => {
        const over =
          hit?.inside && frame.current && payload.current
            ? destination(frame.current, payload.current, hit.point)
            : undefined
        const content=entity?.isPortal||entity?.entityKind==='web.url'
        const available=!!over&&!(content&&over.folder)
        frame.current?.classList.toggle('nv-sp-drop-hot',available)
        const source=entity?.folderPath||entity?.filePath||entity?.path
        const where=over?.folder
        const same=where && source && !canMoveTo(source,where)
        highlight(content||same?null:over?.highlight)
        if(!entity||!over||!payload.current||!available)return
        if(where&&!content)return moveLabel(source||'',where,folderLabels(t))
        const desk=payload.current.caps.find(cap=>cap.id===over.cap)
        const name=desk?.folderPath||payload.current.title
        return source===desk?.folderPath&&!content?t('spatial.air.keep'):fmt(t,'spatial.air.show',{where:name})
      },
      onDrop: (entity, point) => {
        const live = payload.current
        if (!live || !frame.current || root !== entity.root || root !== live.projectRoot) return false
        const target = destination(frame.current, live, point)
        if (!target) return false
        const report = placementFailure(layout, t, entity.label)
        if (entity.isPortal || entity.entityKind === 'web.url') {
          const { scope, capId, stickerId } = entity
          if (target.folder || !scope || !capId || !stickerId) return false
          void layout
            .update((data) => transferSticker(data, { scope, cap: capId }, {...target,visible:live.entitiesByCap[target.cap]}, stickerId), live.observed)
            .catch(report)
          return true
        }
        const path = entity.folderPath || entity.filePath || entity.path
        if (!path || !entity.fileId || index.byPath.get(path)?.fileId !== entity.fileId) return false
        const toDir = target.folder
        if (!toDir) {
          void placeOriginal(live, index, layout, { path, fileId: entity.fileId }, target, reload).catch(report)
          return true
        }
        if (!canMoveTo(path,toDir)) return true
        const destinationFolder = index.byPath.get(toDir)
        if (!destinationFolder?.dir || !destinationFolder.fileId || destinationFolder.fileId !== target.folderId)
          return false
        void layout.flush()
          .then(() => moveOriginal({root,from:path,fileId:entity.fileId,toDir,toDirId:destinationFolder.fileId},{index,t,reload,layout}))
          .catch(report)
        return true
      },
    })
    return () => {
      offTree()
      offTrash()
      offBoard()
      highlight(null)
      frame.current?.classList.remove('nv-sp-drop-hot')
    }
  }, [frame, payload, ready, root, tree, t, reload, layout])
}
