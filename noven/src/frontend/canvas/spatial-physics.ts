/**
 * Unified Global Spatial Physics Engine (`spatial-physics.ts`).
 *
 * Implements the single-plane physical space model:
 * - One global viewport coordinate space `(0, 0) -> (window.innerWidth, window.innerHeight)`.
 * - Three clean object states: Docked (in container) -> Airborne (held by pointer) -> Parked (floating top-layer).
 * - Container DropZone protocol: targets register bounds, attraction field, hover feedback, and drop semantics.
 * - Zero `postMessage` latency: same-origin canvas frames invoke this engine synchronously via `window.__NOVEN_SPATIAL_PHYSICS__`.
 *
 * @module noven-shell/client/canvas/spatial-physics
 */
import { parentDir, trashBatchLimit, type WorkspaceFile } from 'noven-ledger/workspace-model'
import type { SpatialViewRef } from './spatial-bridge.ts'

export interface SpatialEntityPayload extends SpatialViewRef {
  readonly root: string
  readonly scope?: string
  readonly capId?: string
  readonly isPortal?: boolean
  readonly portalTarget?: import('noven-ledger/workspace-board').DeskTile['portalTarget']
  readonly kvRows?: readonly { readonly k: string; readonly v: string }[]
  readonly sourceZoneId?: string
  readonly filePath?: string
  readonly originKey?: string
  readonly entries?: readonly WorkspaceFile[] | undefined
}

// [设计意图] 回收整个目录只产生一个可还原的原件。保留拖起时每一行的身份，
// 在废纸篓这一处合并父子，不能影响用户向对话同时引用目录和单个文件。
// 同一批在指针经过时会多次命中，按不可变选区记住结果，松手后可随选区释放。
const batches = new WeakMap<readonly WorkspaceFile[], readonly WorkspaceFile[]>()
function trashRoots(entries: readonly WorkspaceFile[]) {
  if (entries.length < 2) return entries
  const cached = batches.get(entries)
  if (cached) return cached
  const selected = new Set(entries.map(entry => entry.path))
  const roots = entries.filter(entry => {
    for (let path = parentDir(entry.path); path; path = parentDir(path)) {
      if (selected.has(path)) return false
    }
    return true
  })
  batches.set(entries, roots)
  return roots
}

export const exceedsTrashLimit = (entity: SpatialEntityPayload | null) =>
  !!entity?.entries && trashRoots(entity.entries).length > trashBatchLimit

/**
 * @param entity One airborne sticker or a group lifted from the project tree.
 * @returns The originals chosen at pickup. Never rebuild them from a later listing.
 */
export function entityTrashEntries(entity: SpatialEntityPayload): readonly WorkspaceFile[] {
  if (entity.isPortal || entity.entityKind === 'web.url') return []
  if (entity.entries?.length) return trashRoots(entity.entries)
  const path = entity.filePath || entity.folderPath || entity.path
  return path ? [{ path, ...(entity.fileId && { fileId: entity.fileId }) }] : []
}

/** @returns Whether this project can show a trash drop, including an oversized selection warning. */
export function acceptsTrash(root: string | undefined, entity: SpatialEntityPayload): boolean {
  if (!root || root !== entity.root || entity.isPortal) return false
  if (entity.entityKind === 'web.url') return !!entity.stickerId
  const entries = entityTrashEntries(entity)
  return entries.length > 0 && entries.every(row => !!row.fileId)
}

export interface SpatialBody {
  readonly bodyId: string
  readonly entity: SpatialEntityPayload
  /** Top-left position in global viewport coordinates. */
  readonly x: number
  readonly y: number
  /** Pointer offset inside the body at grab time (zero jump on lift). */
  readonly grabX: number
  readonly grabY: number
  /** Real sticker dimensions from the originating container. */
  readonly w: number
  readonly h: number
  /** Physical state: airborne (following pointer) or parked (resting on global top layer). */
  readonly state: 'airborne' | 'parked'
  /** Active drop zone currently inhaling this body, if any. */
  readonly parkedAt?: {x:number;y:number} | undefined
  readonly dropText?: string | undefined
  readonly inhaledZoneId: string | null
  /** Target anchor point when inhaled into a spoke/slot. */
  readonly inhaleAnchor?: { readonly x: number; readonly y: number } | undefined
}

export interface DropZoneHit {
  readonly point: { readonly x: number; readonly y: number }
  readonly proximity: number
  readonly inside: boolean
  readonly inhaled: boolean
  readonly anchor?: { readonly x: number; readonly y: number }
}

export interface SpatialDropZone {
  readonly id: string
  readonly kind: 'composer-spoke' | 'canvas-grid' | 'tree' | 'trash'
  /** Outer attraction field radius in px (for smooth proximity glow). */
  readonly fieldRadius: number
  /** Inner capture/inhale margin in px outside the rect. */
  readonly inhaleMargin: number
  /** Hidden documents keep layout boxes. Never let a covered surface accept a drop. */
  visibleAt?(x:number,y:number):boolean
  getRect(x:number,y:number): DOMRect | null
  accepts(entity: SpatialEntityPayload, isRegrabFromParked: boolean): boolean
  /** Optional custom anchor point when inhaling (e.g. composer top spoke slot). */
  getInhaleAnchor?(rect: DOMRect): { readonly x: number; readonly y: number }
  onFieldUpdate?(entity: SpatialEntityPayload | null, hit: DropZoneHit | null): string | void
  onDrop(entity: SpatialEntityPayload, point: { readonly x: number; readonly y: number }): boolean
}

export interface LiftOptions {
  readonly entity: SpatialEntityPayload
  readonly pointerX: number
  readonly pointerY: number
  readonly rectLeft: number
  readonly rectTop: number
  readonly width: number
  readonly height: number
}

type Listener = () => void

class SpatialPhysicsEngine {
  private bodies: readonly SpatialBody[] = []
  private readonly listeners = new Set<Listener>()
  private readonly zones = new Set<SpatialDropZone>()

  private emit(): void {
    for (const fn of this.listeners) fn()
  }

  composerAt(x:number,y:number) {
    for (const zone of this.zones) {
      if (zone.kind==='composer-spoke' && this.measureZone(zone,x,y)?.inside) return true
    }
    return false
  }

  getBodies(): readonly SpatialBody[] {
    return this.bodies
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  registerDropZone(zone: SpatialDropZone): () => void {
    this.zones.add(zone)
    return () => {
      zone.onFieldUpdate?.(null, null)
      this.zones.delete(zone)
    }
  }

  /**
   * Resolve resting previews through the canvas's current original lookup.
   * Preserve each position. An active gesture retains its exact pickup until release.
   */
  reconcileParked(root: string, resolve: (entity: SpatialEntityPayload) => SpatialEntityPayload | undefined): void {
    const next: SpatialBody[] = []
    let changed = false
    for (const body of this.bodies) {
      if (body.state !== 'parked' || body.entity.root !== root) {
        next.push(body)
        continue
      }
      const entity = resolve(body.entity)
      if (entity !== body.entity) changed = true
      if (entity) next.push(entity === body.entity ? body : { ...body, entity })
    }
    if (changed) {
      this.bodies = next
      this.emit()
    }
  }

  /** Lift an entity from its docked container into the global Airborne state with zero coordinate jump. */
  lift(opts: LiftOptions): string {
    const w = Math.max(1,Math.min(Math.round(opts.width), window.innerWidth-24))
    const h = Math.max(1,Math.min(Math.round(opts.height), window.innerHeight-24))
    // Preserve the pickup point even for a card grabbed at the lower edge.
    const grabX = Math.max(0,Math.min(w,(opts.pointerX-opts.rectLeft)*w/Math.max(1,opts.width)))
    const grabY = Math.max(0,Math.min(h,(opts.pointerY-opts.rectTop)*h/Math.max(1,opts.height)))
    const bodyId = `body-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const body: SpatialBody = {
      bodyId,
      entity: opts.entity,
      x: opts.pointerX - grabX,
      y: opts.pointerY - grabY,
      grabX,
      grabY,
      w,
      h,
      state: 'airborne',
      inhaledZoneId: null,
    }
    this.bodies = [...this.bodies.filter(b => b.entity.root !== opts.entity.root || b.entity.id !== opts.entity.id), body]
    this.evaluateFields(body, opts.pointerX, opts.pointerY, false)
    return bodyId
  }

  /** Re-grab a Parked body from the global top layer. */
  grabParked(bodyId: string, pointerX: number, pointerY: number): boolean {
    const target = this.bodies.find(b => b.bodyId === bodyId)
    if (!target || target.state!==`parked`) return false
    const grabX = pointerX-target.x
    const grabY = pointerY-target.y
    const updated: SpatialBody = {
      ...target,
      parkedAt:{x:target.x,y:target.y},
      grabX,
      grabY,
      x: pointerX - grabX,
      y: pointerY - grabY,
      state: 'airborne',
      inhaledZoneId: null,
      inhaleAnchor: undefined,
    }
    this.bodies = this.bodies.map(b => (b.bodyId === bodyId ? updated : b))
    this.evaluateFields(updated, pointerX, pointerY, true)
    return true
  }

  /** Move an Airborne body 1:1 with the pointer in global viewport coordinates. */
  move(bodyId: string, pointerX: number, pointerY: number, isRegrabFromParked = false): void {
    const cur = this.bodies.find(b => b.bodyId === bodyId)
    if (!cur || cur.state !== 'airborne') return
    const next: SpatialBody = {
      ...cur,
      x: pointerX - cur.grabX,
      y: pointerY - cur.grabY,
    }
    this.evaluateFields(next, pointerX, pointerY, isRegrabFromParked)
  }

  /** Release an Airborne body: either drop into the inhaling DropZone, or Park at absolute coordinates. */
  release(bodyId: string, pointerX: number, pointerY: number, isRegrabFromParked = false, covered = false): void {
    const cur = this.bodies.find(b => b.bodyId === bodyId)
    if (!cur) return

    const bestZone = this.findInhalingZone(cur.entity, pointerX, pointerY, isRegrabFromParked)
    this.clearAllFields()

    if (covered && bestZone?.kind !== 'composer-spoke') return this.cancel(bodyId)
    if (bestZone && bestZone.onDrop(cur.entity, { x: pointerX, y: pointerY })) {
      this.bodies = this.bodies.filter(b => b.bodyId !== bodyId)
      this.emit()
      return
    }

    // A panel over the desk may stop accepting references while a drag is
    // underway. Never park on the panel or route the drop to a hidden folder.
    if (covered) return this.cancel(bodyId)

    // Tree-origin drags released outside any valid container gently snap back (no stray parked card over sidebar).
    if (cur.entity.sourceZoneId === 'tree') {
      this.bodies = this.bodies.filter(b => b.bodyId !== bodyId)
      this.emit()
      return
    }

    // No container claimed the body -> Park cleanly on the global top layer (survives session/project switches).
    const maxX = Math.max(12, window.innerWidth - cur.w - 12)
    const maxY = Math.max(12, window.innerHeight - cur.h - 12)
    const parkedX = Math.max(12, Math.min(maxX, pointerX - cur.grabX))
    const parkedY = Math.max(12, Math.min(maxY, pointerY - cur.grabY))
    this.bodies = this.bodies.map(b => (b.bodyId === bodyId
      ? { ...b, x: parkedX, y: parkedY, state: 'parked', parkedAt:undefined, dropText:undefined, inhaledZoneId: null, inhaleAnchor: undefined }
      : b))
    this.emit()
  }

  /** Interrupted gestures must never commit a drop on the last hovered target. */
  cancel(bodyId: string): void {
    this.clearAllFields()
    const origin=this.bodies.find(body=>body.bodyId===bodyId)?.parkedAt
    if(!origin)return this.dismiss(bodyId)
    this.bodies=this.bodies.map(body=>body.bodyId===bodyId?
      {...body,...origin,state:'parked',parkedAt:undefined,inhaledZoneId:null,inhaleAnchor:undefined,dropText:undefined}:body)
    this.emit()
    this.fitViewport()
  }

  /** Keep the close button and enough of the title reachable when the window shrinks. */
  fitViewport():void {
    let changed=false
    const next=this.bodies.map(b=>{
      if(b.state!=='parked')return b
      const w=Math.min(b.w,innerWidth-24),h=Math.min(b.h,innerHeight-24)
      const x=Math.max(12,Math.min(innerWidth-w-12,b.x))
      const y=Math.max(12,Math.min(innerHeight-h-12,b.y))
      if(b.x===x&&b.y===y&&w===b.w&&h===b.h)return b
      changed=true
      return {...b,x,y,w,h}
    })
    if(changed){this.bodies=next;this.emit()}
  }

  dismiss(bodyId: string): void {
    if (!this.bodies.some(b => b.bodyId === bodyId)) return
    this.bodies = this.bodies.filter(b => b.bodyId !== bodyId)
    this.emit()
  }

  private measureZone(zone: SpatialDropZone, x: number, y: number): DropZoneHit | null {
    if (zone.visibleAt && !zone.visibleAt(x,y)) return null
    const r = zone.getRect(x,y)
    if (!r || r.width <= 0 || r.height <= 0) return null
    const dx = Math.max(r.left - x, 0, x - r.right)
    const dy = Math.max(r.top - y, 0, y - r.bottom)
    const dist = Math.hypot(dx, dy)
    const inside = dist === 0
    const inhaled = dist <= zone.inhaleMargin
    const proximity = zone.fieldRadius > 0
      ? Math.max(0, Math.min(1, 1 - dist / zone.fieldRadius))
      : (inside ? 1 : 0)
    const anchor = inhaled && zone.getInhaleAnchor ? zone.getInhaleAnchor(r) : undefined
    return { point: { x, y }, proximity, inside, inhaled, ...(anchor && { anchor }) }
  }

  private findInhalingZone(
    entity: SpatialEntityPayload,
    x: number,
    y: number,
    isRegrabFromParked: boolean,
  ): SpatialDropZone | null {
    let best: SpatialDropZone | null = null
    let bestPriority = -1
    for (const zone of this.zones.values()) {
      if (!zone.accepts(entity, isRegrabFromParked)) continue
      const hit = this.measureZone(zone, x, y)
      if (!hit || !hit.inhaled) continue
      // Composer spoke always wins over broader background containers when overlapping.
      const prio = zone.kind === 'composer-spoke' ? 3 : zone.kind === 'trash' ? 2 : 1
      if (prio > bestPriority) {
        bestPriority = prio
        best = zone
      }
    }
    return best
  }

  private evaluateFields(
    body: SpatialBody,
    x: number,
    y: number,
    isRegrabFromParked: boolean,
  ): void {
    let dropText: string | undefined
    let inhaledZoneId: string | null = null
    let inhaleAnchor: { readonly x: number; readonly y: number } | undefined
    let bestPrio = -1

    for (const zone of this.zones.values()) {
      if (!zone.accepts(body.entity, isRegrabFromParked)) {
        zone.onFieldUpdate?.(null, null)
        continue
      }
      const hit = this.measureZone(zone, x, y)
      const text=zone.onFieldUpdate?.(body.entity, hit)
      if (hit?.inhaled) {
        const prio = zone.kind === 'composer-spoke' ? 3 : zone.kind === 'trash' ? 2 : 1
        if (prio > bestPrio) {
          bestPrio = prio
          dropText=text||undefined
          inhaledZoneId = zone.id
          inhaleAnchor = hit.anchor
        }
      }
    }

    const updated: SpatialBody = {
      ...body,
      dropText,
      inhaledZoneId,
      inhaleAnchor,
    }
    this.bodies = this.bodies.map(b => (b.bodyId === body.bodyId ? updated : b))
    this.emit()
  }

  private clearAllFields(): void {
    for (const zone of this.zones.values()) {
      zone.onFieldUpdate?.(null, null)
    }
  }
}

export const spatialPhysics = new SpatialPhysicsEngine()

declare global {
  interface Window {
    __NOVEN_SPATIAL_PHYSICS__?: SpatialPhysicsEngine
  }
}

if (typeof window !== 'undefined') {
  window.__NOVEN_SPATIAL_PHYSICS__ = spatialPhysics
}
