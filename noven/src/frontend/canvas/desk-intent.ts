import type { DeskFrame } from './desk-context.ts'

// [设计意图] 同一项目内，按对话和消息共同保存发话时看到的页面与贴纸。
// 切换对话或停止只撤销正在操作的权限，尚未开场的消息各取一次自己的位置。
// 切项目不改变来源。身份不明、已用或已淘汰时拒绝借用当前选择。
export function pendingIntents<T = string>() {
  const pending = new Map<string, T>()
  return {
    note(session: string, message: string, origin: T | undefined) {
      if (!session || !message || origin === undefined) return
      const key = JSON.stringify([session, message])
      if (pending.has(key)) return
      if (pending.size >= 128) pending.delete(pending.keys().next().value!)
      pending.set(key, origin)
    },
    take(session: string, message: string | undefined) {
      if (!session || !message) return
      const key = JSON.stringify([session, message])
      const result = pending.get(key)
      pending.delete(key)
      return result
    },
    clear() {
      pending.clear()
    },
  }
}

/** The spoken instruction belongs to this room and object, even while the model is thinking. */
export function deskIntent(view: { identity: string; frame: Pick<DeskFrame, 'sticker'> } | undefined) {
  if (!view) return
  const selected = view.frame.sticker
  return JSON.stringify([
    view.identity,
    selected?.id,
    selected?.fileId,
    selected?.portalTarget?.id,
    selected?.portalTarget?.fileId,
    selected?.unavailable,
  ])
}

// Path-derived ids can survive a replacement. Keep file identities on this device only.
// Hiding an item need not end a turn, but the same id must never retarget another file.
type Tile = DeskFrame['tiles'][number]
function identityOf(tile: Tile) {
  return JSON.stringify([tile.fileId, tile.portalTarget?.id, tile.portalTarget?.fileId, tile.url, tile.unavailable])
}
export function rememberVisible(tiles:readonly Tile[], visible?:readonly {id:string}[]) {
  const ids = new Set(visible?.map(item=>item.id))
  const seen = new Map<string,string>()
  if(ids.size) for(const tile of tiles) if(ids.has(tile.id))seen.set(tile.id,identityOf(tile))
  return seen
}
export function visibleMatches(seen:ReadonlyMap<string,string>, tiles:readonly Tile[]) {
  return !seen.size || tiles.every(tile=>!seen.has(tile.id) || seen.get(tile.id)===identityOf(tile))
}

// [设计意图] 相邻原件已换，不沿用整桌权限。只有发话时就看见并选定的同一原件可以继续。
// 不可借用新位置的同名文件、断开的链接、后来才选中的贴纸或未见过的对象。
export function witnessedSelection(seen: ReadonlyMap<string, string>, selected: Tile | undefined) {
  if (!selected || selected.unavailable || !(selected.portalTarget?.fileId ?? selected.fileId)) return
  if (seen.get(selected.id) === identityOf(selected)) return selected
}
