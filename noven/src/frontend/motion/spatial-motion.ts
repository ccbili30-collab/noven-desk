/**
 * [设计意图] 跨目录和跨文档拖动保留原贴纸的内容、形状与握持点。
 * 展示层不接管坐标，目录归属交给落点操作。换页时先配对同一对象，再让空壳就近复用。
 * 播放中的内容由原生舞台单独保留，不能拿另一份文件替换播放中的节点。
 */
export const SPATIAL_MOTION_CSS = `
iframe.nv-sp-frame.nv-sp-drop-hot {
  outline: 2px solid color-mix(in srgb, var(--nv-accent) 62%, transparent);
  outline-offset: -2px;
}
.nv-air-plane { position: fixed; inset: 0; z-index: 900; pointer-events: none; }
.nv-air-sticker { touch-action:none; }
.nv-air-sticker {
  position: fixed; top: 0; left: 0; pointer-events: auto; cursor: grab; overflow: hidden;
  will-change: transform, width, height;
  border-radius: 17px; background: var(--nv-surface);
  border: 1px solid var(--nv-divider); box-shadow: var(--nv-shadow-lift);
  display: flex; flex-direction: column;
  transition: box-shadow var(--nv-dur-fast) var(--nv-ease-out);
}
.nv-air-sticker.is-airborne { pointer-events: none; cursor: grabbing; }
.nv-air-sticker.is-inhaled {
  border-radius: 13px; background: var(--nv-surface); border-color: var(--nv-accent);
  box-shadow: 0 4px 16px color-mix(in srgb, var(--nv-accent) 22%, transparent);
  transition: transform var(--nv-dur-snap) var(--nv-ease-spring), width var(--nv-dur-switch) var(--nv-ease-spring), height var(--nv-dur-switch) var(--nv-ease-spring), border-radius var(--nv-dur-switch) var(--nv-ease-spring);
}
.nv-air-head { height: 36px; padding: 0 10px 0 13px; display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.nv-air-title { font-size: 13px; font-weight: 600; color: var(--nv-primary-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.nv-air-body { flex: 1; min-height: 0; padding: 0 8px 8px; display: flex; }
.nv-air-cover { position: relative; flex: 1; border-radius: 11px; overflow: hidden; background: var(--nv-pane); }
.nv-air-cover img { width: 100%; height: 100%; object-fit: cover; object-position: center 22%; display: block; }
.nv-air-sticker.has-full-cover .nv-air-head {
  position: relative; z-index: 3;
  background: linear-gradient(180deg, color-mix(in srgb, var(--nv-primary-text) 48%, transparent) 0%, transparent 100%);
}
.nv-air-sticker.has-full-cover .nv-air-title { color: var(--nv-surface); }
.nv-air-sticker.has-full-cover .nv-air-close { color: var(--nv-surface); }
.nv-air-sticker.has-full-cover .nv-air-body { position: absolute; inset: 0; padding: 0; z-index: 1; }
.nv-air-sticker.has-full-cover .nv-air-cover { border-radius: inherit; }
.nv-air-scrim { position: absolute; inset: 0; background: linear-gradient(180deg, transparent 35%, color-mix(in srgb, var(--nv-primary-text) 72%, transparent) 100%); }
.nv-air-sub { position: absolute; left: 9px; right: 9px; bottom: 7px; font-size: 11px; line-height: 1.35; color: var(--nv-surface); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.nv-air-prose { flex: 1; border-radius: 10px; background: var(--nv-pane); padding: 8px 10px; font-size: 11.5px; line-height: 1.48; color: var(--nv-secondary-text); white-space: pre-wrap; overflow: hidden; }
.nv-air-kv { flex: 1; border-radius: 10px; background: var(--nv-pane); padding: 7px 10px; display: flex; flex-direction: column; gap: 4px; overflow: hidden; }
.nv-air-kv-row { display: flex; gap: 6px; font-size: 11px; line-height: 1.35; }
.nv-air-kv-k { color: var(--nv-secondary-text); flex-shrink: 0; }
.nv-air-kv-v { color: var(--nv-primary-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nv-air-blank { flex: 1; border-radius: 10px; background: var(--nv-pane); }
.nv-air-mini {
  position: relative; width: 100%; height: 100%; padding: 7px 9px;
  display: flex; flex-direction: column; gap: 3px; overflow: hidden;
}
.nv-air-mini-cover { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.nv-air-mini-cap {
  position: absolute; left: 6px; right: 6px; bottom: 5px; z-index: 1;
  font-size: 10.5px; font-weight: 600; color: var(--nv-surface);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.nv-air-mini-title {
  font-size: 11px; font-weight: 600; color: var(--nv-primary-text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.nv-air-mini-prose {
  font-size: 10px; line-height: 1.3; color: var(--nv-secondary-text);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.nv-air-sticker .nv-air-close { flex:none; margin-left:auto; }
.nv-air-close:hover { background: var(--nv-divider); color: var(--nv-primary-text); }

`

export interface MorphNode {
  readonly id: string
  readonly entityKey: string
  readonly cx: number
  readonly cy: number
}

export interface MorphPairing {
  readonly nextId: string
  readonly prevId: string
  readonly shared: boolean
}

/**
 * Pure FLIP + Nearest-Neighbor pairing algorithm:
 * 1) Shared entities (same `entityKey`) fly directly to their new coordinates.
 * 2) Distinct modules pair greedily with the geometrically closest previous shell.
 */
export function computeNearestMorphPairs(
  prev: readonly MorphNode[],
  next: readonly MorphNode[],
): readonly MorphPairing[] {
  const used = new Set<string>()
  const pairs: MorphPairing[] = []
  const matchedNext = new Set<string>()
  const identities = new Map<string, MorphNode[]>()
  for (const p of prev) {
    const same = identities.get(p.entityKey)
    if (same) same.push(p)
    else identities.set(p.entityKey, [p])
  }

  for (const n of next) {
    const hit = identities.get(n.entityKey)?.shift()
    if (hit) {
      used.add(hit.id)
      matchedNext.add(n.id)
      pairs.push({ nextId: n.id, prevId: hit.id, shared: true })
    }
  }

  for (const n of next) {
    if (matchedNext.has(n.id)) continue
    let best: MorphNode | undefined
    let bestDist = Infinity
    for (const p of prev) {
      if (used.has(p.id)) continue
      const d = Math.hypot(p.cx - n.cx, p.cy - n.cy)
      if (d < bestDist) { bestDist = d; best = p }
    }
    if (best) {
      used.add(best.id)
      pairs.push({ nextId: n.id, prevId: best.id, shared: false })
    }
  }
  return pairs
}

/** Slide a liquid pill element behind the active tab/capsule with GPU `translate3d`. */
export function syncSlidingPill(pill: HTMLElement | null, active: HTMLElement | null, instant = false): void {
  if (!pill) return
  if (!active) { pill.style.opacity = '0'; return }
  if (instant) pill.style.transition = 'none'
  pill.style.opacity = '1'
  pill.style.width = `${active.offsetWidth}px`
  pill.style.transform = `translate3d(${active.offsetLeft}px,0,0)`
  if (instant) { void pill.offsetWidth; pill.style.transition = '' }
}
