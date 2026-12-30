/**
 * [设计意图] 画布和发出指令的窗口共用一个选择。页签和原件能跟随改名，快捷方式
 * 保留各自的选择。找不到原件或不能唯一识别时，清掉指向，避免误选同名替代品。
 * @module noven-shell/client/canvas/desk-selection
 */
import { readColdSync, writeCold } from '../ui/cold-store.ts'
import { placementKey, type DeskTile, type SpatialCapPayload } from 'noven-ledger/workspace-board'

export interface DeskSelection {
  readonly capId: string
  readonly capKey: string
  readonly stickerId: string | null
  readonly stickerKey: string | null
}

// [设计意图] 选择与输入可能只相距一帧。画布先公布当前对象，界面随后才收到跨窗口消息。
// 只记身份，不传原文。按画布、项目和房间核对，换窗口或切项目不会借用旧选择。
const live = new WeakMap<Document, { root: string; scope: string; selection: DeskSelection }>()

function identify<T extends DeskTile | SpatialCapPayload>(items: readonly T[], id: string, key: string) {
  const matches = items.filter(item => placementKey(item) === key)
  return matches.length === 1 ? matches[0] : matches.find(item => item.id === id)
}

/** Same functions on both sides of the canvas frame, including while a refresh is in flight. */
export const deskSelection = {
  /** Each canvas keeps one return location across any number of temporary visits. */
  visits() {
    let home: { scope: string; folder?: string; top: number; expanded: boolean; view: DeskSelection } | undefined
    return {
      get active() { return !!home },
      move(next: { visit?: object; scopeId: string; folderId?: string; activeCap?: string },
          projectChanged: boolean, scope: string, folder: string | undefined, stage: HTMLElement, read: () => DeskSelection) {
        if (projectChanged) home = undefined
        const leaving = !next.visit && home
        const entering = !!next.visit && !home
        if (entering) home = { scope, ...(folder && {folder}), top:stage.scrollTop,
          expanded:stage.classList.contains('expanded'), view:read() }
        const resume = leaving && leaving.scope === next.scopeId && leaving.folder === next.folderId ? leaving : undefined
        if (leaving) home = undefined
        const changed = projectChanged || next.scopeId !== scope || entering || !!leaving ||
          (!!next.visit && next.activeCap !== read().capId)
        return { changed, resume, remember: !projectChanged && changed && !next.visit && !leaving }
      }
    }
  },
  publish(frame: Document, root: string, scope: string, selection: DeskSelection) {
    live.set(frame, { root, scope, selection })
  },
  current(frame: Document | null, root: string, scope: string) {
    const row = frame && live.get(frame)
    return row && row.root === root && row.scope === scope ? row.selection : undefined
  },
  saved: (key: string) => readColdSync<string>('desk', key),
  remember(key: string | undefined, cap: SpatialCapPayload): void {
    if (key && cap.fileId && deskSelection.saved(key) !== cap.fileId) writeCold('desk', key, cap.fileId)
  },
  read(cap: SpatialCapPayload, tile?: DeskTile): DeskSelection {
    return { capId: cap.id, capKey: placementKey(cap),
      stickerId: tile?.id ?? null, stickerKey: tile ? placementKey(tile) : null }
  },
  resolve<T extends DeskTile>(view: DeskSelection, caps: readonly SpatialCapPayload[], byCap: Readonly<Record<string, readonly T[]>>) {
    const cap = identify(caps, view.capId, view.capKey)
    const sticker = cap && view.stickerId && view.stickerKey
      ? identify(byCap[cap.id] ?? [], view.stickerId, view.stickerKey) : undefined
    return { cap, sticker }
  },
}
