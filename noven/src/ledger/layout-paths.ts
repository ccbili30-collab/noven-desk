/**
 * The layout schema owns paths in known fields only. All other strings belong to
 * the author, including URLs, captions and the contents of extension records.
 */
import { faceKey } from './sticker-faces.ts'
import { occupiedEntry } from './project-files.ts'
import { layoutStorageKey } from './workspace-model.ts'

type Fields = Record<string, unknown>
function object(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Prefixes of schema fields that carry a physical project address. */
const pathTags = ['file-', 'dir-', 'doc:', 'dir:', 'folder:', 'cover:file-', 'cover:dir-', 'frame:file-', 'frame:dir-', 'noven.sp3:dir:', 'noven.sp3.media:dir:']

function rekey(fields: Fields, map: (key: string) => string) {
  const mapped = new Map<string, unknown>()
  let changed = false
  for (const [key, value] of Object.entries(fields)) {
    const next = map(key)
    if (mapped.has(next)) throw occupiedEntry()
    mapped.set(next, value)
    if (next !== key) changed = true
  }
  if (!changed) return
  for (const key of Object.keys(fields)) delete fields[key]
  for (const [key, value] of mapped) Object.defineProperty(fields, key, { value, enumerable: true, writable: true, configurable: true })
}

/**
 * [设计意图] 搬家时所有后代也跟着走。只按完整路径段更新已确认的移动。
 * 入篓路径含唯一条目编号，复用原名不会自动接管旧链接。清空后保留外部入口，
 * 只有显式改挂才允许它指向另一个对象。不能把用户标题或正文当成路径批量替换。
 * @param store Private snapshot inside the project queue.
 * @param from Source relative path.
 * @param to Actual destination relative path.
 * @param stale References whose physical target did not match this source.
 */
export function moveSpatialReferences(store: Fields, from: string, to: string, stale?: ReadonlySet<Fields>): void {
  if (from === to) return
  const path = (s: string) => s === from || s.startsWith(from + '/') ? to + s.slice(from.length) : s
  mapLayoutPaths(store, path, target => !stale?.has(target))
}

/**
 * Visit actual layout addresses with one path rule, also used for an internal move.
 * @param store Private layout to update.
 * @param path Return the current project-relative location of an original.
 * @param follow Only explicitly verified links may follow a move.
 */
export function mapLayoutPaths(store: Fields, path: (value: string) => string, follow?: (target: Fields) => boolean): void {
  const tagged = (s: string) => {
    for (const tag of pathTags) {
      if (s.startsWith(tag)) return tag + path(s.slice(tag.length))
    }
    return s
  }
  const update = (row: unknown) => {
    if (!object(row)) return
    for (const field of ['id', 'capId', 'activeCap']) {
      const value = row[field]
      if (typeof value === 'string') row[field] = tagged(value)
    }
    for (const field of ['path', 'folderPath', 'filePath']) {
      const value = row[field]
      if (typeof value === 'string') row[field] = path(value)
    }
    if (object(row.portalTarget) && follow?.(row.portalTarget)) update(row.portalTarget)
  }
  rekey(store, tagged)
  for (const [key, value] of Object.entries(store)) {
    if (!object(value)) continue
    if (key === faceKey || key.startsWith('noven.sp3.media:')) rekey(value, tagged)
    if (key === faceKey) {
      for (const face of Object.values(value)) {
        if (object(face) && typeof face.viewPath === 'string') face.viewPath = path(face.viewPath)
      }
    }
    if (!key.startsWith('noven.sp3:')) continue
    update(value)
    if (Array.isArray(value.caps)) value.caps.forEach(update)
    if (Array.isArray(value.hidden)) value.hidden = value.hidden.map(k => typeof k === 'string' ? tagged(k) : k)
    if (object(value.layout)) {
      rekey(value.layout, tagged)
      for (const list of Object.values(value.layout)) if (Array.isArray(list)) list.forEach(update)
    }
  }
}

/** Project-relative holding address for the placement of an original currently outside the project. */
export const unavailablePrefix = '.noven/unavailable/'

/**
 * [设计意图] 暂时不在的原件和整张桌面只留一处恢复位置。复制时从副本中排除，
 * 清空废纸篓时只处理选中的条目。连同桌上的网页、链接和它们的局部装饰一起处理。
 * 其他桌面上指向这些原件的链接仍是独立的入口，不能跟着清理。
 * @param store Private layout fragment for a copy, or the complete layout when emptying trash.
 * @param entries Exclude all reservations in the copy, or only these verified trash entries.
 */
export function omitReservations(store: Fields, entries: 'copy' | ReadonlySet<string>) {
  const selected = (id: string) => entries === 'copy' || entries.has(id)
  const held = (path: unknown) => {
    if (typeof path !== 'string') return false
    if (path.startsWith(unavailablePrefix)) return entries === 'copy'
    return path.startsWith('.noven/trash/') && selected(path.split('/')[2]!)
  }
  const tagged = (value: unknown) => typeof value === 'string' && pathTags.some(tag => value.startsWith(tag) && held(value.slice(tag.length)))
  const keep = (row: unknown) => !object(row) || row.isPortal === true ||
    !(tagged(row.id) || held(row.path) || held(row.folderPath) || (typeof row.trashedWeb === 'string' && selected(row.trashedWeb)))
  const faces = store[faceKey]
  for (const [key, value] of Object.entries(store)) {
    const omitBoard = tagged(key)
    if (omitBoard) delete store[key]
    if (!object(value)) continue
    if (key === faceKey || key.startsWith('noven.sp3.media:')) {
      for (const cover of Object.keys(value)) if (tagged(cover)) delete value[cover]
    }
    if (!key.startsWith('noven.sp3:')) continue
    if (tagged(value.activeCap)) delete value.activeCap
    if (Array.isArray(value.caps)) value.caps = value.caps.filter(keep)
    if (Array.isArray(value.hidden)) value.hidden = value.hidden.filter(k => !tagged(k))
    if (!object(value.layout)) continue
    const media = store[layoutStorageKey(store, key.replace('noven.sp3:', 'noven.sp3.media:'))]
    for (const [cap, list] of Object.entries(value.layout)) {
      const omitDesk = omitBoard || tagged(cap)
      if (omitDesk) delete value.layout[cap]
      if (!Array.isArray(list)) continue
      const kept = list.filter(row => {
        if (!omitDesk && keep(row)) return true
        if (object(row) && typeof row.id === 'string') {
          // A web original lives on its desk. Links on other desks never own its face.
          const ownedWeb = row.entityKind === 'web.url' || (typeof row.trashedWeb === 'string' && selected(row.trashedWeb))
          if (object(faces) && ownedWeb && !row.isPortal) delete faces[row.id]
          if (object(media)) {
            delete media['cover:' + row.id]
            delete media['frame:' + row.id]
          }
        }
        return false
      })
      if (!omitDesk) value.layout[cap] = kept
    }
  }
}
