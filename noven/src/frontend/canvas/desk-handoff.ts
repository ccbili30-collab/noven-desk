import { spatialGrid as grid, type DeskTile } from 'noven-ledger/workspace-board'
import type { Board } from './physical-desk.ts'

type Moves = ReturnType<typeof grid.changes>
type Positions = ReturnType<typeof grid.remember>
type Drop = Pick<DeskTile, 'id' | 'col' | 'row' | 'w' | 'h'> & {
  key: string
  resize: boolean
  preview: Moves
  remember: (moves: Moves) => void
}
type BoardEdit = { before: unknown; after: unknown }
type Press = {
  event: PointerEvent
  id: string
  desk: ReturnType<Board['describe']>
  before: DeskTile[]
  drops: Drop[]
  undoRequested?: true
  protect: (drop?: BoardEdit, landed?: BoardEdit) => void
  planned: readonly DeskTile[] | undefined
}

// The canvas submits only arrangement fields. Covers, content and original titles have their own owners.
function seats(items: readonly DeskTile[]) {
  return items.map(
    ({
      id,
      title,
      col,
      row,
      w,
      h,
      isPortal,
      portalTarget,
      custom,
      locked,
      entityKind,
      path,
      folderPath,
      url
    }) => ({
      id,
      title,
      col,
      row,
      w,
      h,
      isPortal,
      portalTarget,
      custom,
      locked,
      entityKind,
      path,
      folderPath,
      url
    })
  )
}

/**
 * [设计意图] 作者按下就能拖，不等助手回信。只暂存这张桌上已松手的每个动作，
 * 依次叠到已确认的整桌位置上。写入走松手时的项目，不向后来打开的页面投递。
 * 不能把助手移动和人手移动当成两端抢写，也不能让已被收起或换掉的原件留下无效撤销。
 */
export function deskHandoff(board: Pick<Board, 'describe' | 'tiles'>) {
  const received = new WeakMap<PointerEvent, DeskTile>()
  let pending: Press | undefined

  function take(
    event: PointerEvent,
    id: string,
    protect: Press['protect'],
    planned?: readonly DeskTile[]
  ) {
    pending = {
      event,
      id,
      protect,
      planned,
      desk: board.describe(),
      before: board.tiles().map((tile) => ({ ...tile })),
      drops: []
    }
  }

  function current() {
    if (!pending) return
    const { root, scope, cap } = board.describe()
    const desk = pending.desk
    if (root === desk.root && scope === desk.scope && cap === desk.cap) return pending
  }

  const snapshot = (press: Press, items: readonly DeskTile[]) => ({
    layout: { [press.desk.cap]: seats(items) }
  })
  function backup(press: Press) {
    if (!press.drops.length) return press.protect()
    const draft = { before: snapshot(press, press.before), after: snapshot(press, board.tiles()) }
    press.protect(draft, press.planned && settle(press, press.planned, false))
  }

  function deferDrop(
    tile: DeskTile,
    resize: boolean,
    remember: Drop['remember'],
    before: Positions
  ) {
    const press = current()
    if (!press) return false
    const { id, col, row, w, h } = tile
    const preview = grid.changes(board.tiles(), before)
    // A newer gesture supersedes an unconfirmed undo. Never send it to another entry.
    delete press.undoRequested
    press.drops.push({
      id,
      key: grid.placementKey(tile),
      col,
      row,
      w,
      h,
      resize,
      remember,
      preview
    })
    backup(press)
    return true
  }

  // [设计意图] 刚松手就撤销时只还原眼前的移动，不碰上一笔历史。
  // 回信到达前，撤掉的落点不进入正式排版，也不再占用撤销次数。
  function pendingUndo() {
    const press = current()
    if (!press) return
    const last = press.drops.at(-1)
    return {
      action: last ? (last.resize ? 'undoResize' : 'undoMove') : null,
      revert() {
        if (press !== current() || press.drops.at(-1) !== last) return false
        if (!last) {
          press.undoRequested = true
          return true
        }
        if (!grid.undo(board.tiles(), last.preview)) return false
        press.drops.pop()
        backup(press)
        return true
      }
    }
  }

  function finishPress(event: PointerEvent, placed?: readonly DeskTile[], undoSaved?: () => void) {
    if (!pending || pending.event !== event) return
    const press = pending
    const requested = press.undoRequested && current() === press
    pending = undefined
    const seat = placed?.find((tile) => tile.id === press.id)
    if (seat) received.set(event, seat)
    if (!press.drops.length) {
      if (requested && placed) undoSaved?.()
      return
    }
    return settle(press, placed ?? press.before, true)
  }

  function settle(press: Press, initial: readonly DeskTile[], remember: boolean) {
    const next = initial.map((tile) => ({ ...tile }))
    let changed = false
    for (const drop of press.drops) {
      const tile = next.find((t) => t.id === drop.id && grid.placementKey(t) === drop.key)
      if (!tile || tile.unavailable || (drop.resize && tile.locked)) continue
      const prior = grid.remember(next)
      if (drop.resize) Object.assign(tile, { w: drop.w, h: drop.h })
      tile.col = Math.min(grid.columns - tile.w, drop.col)
      tile.row = drop.row
      grid.settle(next, tile.id)
      const moves = grid.changes(next, prior)
      if (!moves.size) continue
      if (remember) drop.remember(moves)
      changed = true
    }
    if (!changed) return
    return { before: snapshot(press, initial), after: snapshot(press, next) }
  }

  // [设计意图] 刷新可以改变旁边的贴纸。只续接同桌、同一原件上已确认的助手落点，
  // 另一窗口若改了起始位置仍取消手势。预演和撤销都以最新桌面为准。
  function followGrip(
    event: PointerEvent,
    item: DeskTile,
    cancel: () => void,
    resume: (next: DeskTile, saved: Positions) => string | undefined
  ) {
    const { cap, root, scope } = board.describe()
    const origin = { ...item }
    const key = grid.placementKey(item)
    return () => {
      const desk = board.describe()
      const list = board.tiles()
      const next = list.find((tile) => tile.id === origin.id)
      const seat = received.get(event) ?? origin
      if (
        desk.cap !== cap ||
        desk.root !== root ||
        desk.scope !== scope ||
        !next ||
        grid.placementKey(next) !== key ||
        grid.placementKey(seat) !== key ||
        next.col !== seat.col ||
        next.row !== seat.row ||
        next.w !== seat.w ||
        next.h !== seat.h ||
        !!next.locked !== !!origin.locked
      ) {
        cancel()
        return
      }
      return resume(next, grid.remember(list))
    }
  }
  return {
    take,
    deferDrop,
    pendingUndo,
    finishPress,
    followGrip,
    seats,
    received: (event: PointerEvent) => received.get(event)
  }
}
