/** One face per original across the project. Placements carry only position and size. */
import { faceKey, layoutRecord, type LayoutData } from './layout-changes.ts'
import { layoutStorageKey } from './workspace-model.ts'

export { faceKey }

type Source = { id: string; isPortal?: boolean; portalTarget?: { id: string }; unavailable?: boolean }
/** Illustration names select local, non-executable artwork. Captions are plain text. */
export const illustrationArt = [
  'studio', 'desktop', 'browser', 'layout', 'gallery', 'chat', 'certificate', 'folder',
  'reading', 'sound', 'movie', 'code', 'map', 'calendar', 'game', 'portrait',
] as const
export type Illustration = { readonly art: typeof illustrationArt[number]; readonly caption: string }
type Face = { label?: string; cover?: string; viewPath?: string; illustration?: Illustration }

/** Stored projects and assistant requests use the same vocabulary. Never accept embedded pages or URLs as artwork. */
export function readIllustration(input: unknown): Illustration | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const { art, caption } = layoutRecord(input)
  const name = illustrationArt.find((key) => key === art)
  if (!name || typeof caption !== 'string' || !caption.trim() || caption.length > 48 ||
    /[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u.test(caption)) return
  return { art: name, caption: caption.trim() }
}

/**
 * @param item A live placement or a shortcut to a specific original.
 * @returns Original identifier. Lost links cannot edit a replacement.
 */
export function faceOwner(item: Source): string | undefined {
  return item.unavailable ? undefined : item.isPortal ? item.portalTarget?.id : item.id
}

/**
 * @param data Current project layout.
 * @param id Original identifier.
 * @returns The shared display name and cover; neither is a file rename.
 */
export function stickerFace(data: Readonly<LayoutData>, id: string): Face {
  const book = layoutRecord(data[faceKey])
  const face = Object.hasOwn(book, id) ? layoutRecord(book[id]) : {}
  const illustration = readIllustration(face.illustration)
  return {
    ...(illustration && { illustration }),
    ...(typeof face.label === 'string' && face.label && { label: face.label }),
    ...(typeof face.cover === 'string' && face.cover && { cover: face.cover }),
    ...(typeof face.viewPath === 'string' && face.viewPath && { viewPath: face.viewPath }),
  }
}

/**
 * Change one property without copying artwork into the link or rewriting other properties.
 * @param data Project whose verified original was selected.
 * @param item Selected sticker.
 * @param field Shared part of its face.
 * @param value New value, empty to return to the default.
 * @returns Project with a new face map.
 */
export function setStickerFace<K extends keyof Face>(data: LayoutData, item: Source, field: K, value: Face[K]): LayoutData {
  const id = faceOwner(item)
  if (!id) throw new Error('Missing original')
  const book = { ...layoutRecord(data[faceKey]) }
  const face = { ...layoutRecord(Object.hasOwn(book, id) ? book[id] : undefined) }
  // An explicitly chosen picture replaces a presentation. Removing just the presentation
  // brings back the earlier picture, including the room's inherited sky.
  if (field === 'cover') delete face.illustration
  if (value) face[field] = value
  else delete face[field]
  if (Object.keys(face).length) Object.defineProperty(book, id, { value: face, enumerable: true, configurable: true, writable: true })
  else delete book[id]
  return { ...data, [faceKey]: book }
}

/**
 * [设计意图] 只在读取旧排版时提取原件自己的题名和封面。打开项目不写盘。
 * 不把旧链接的局部装饰猜作原件样式，保留未知字段。新的排版只写一份卡面。
 * @param data Freshly decoded layout, before resolving moves or copies.
 */
export function readOriginalFaces(data: LayoutData): void {
  const book: Record<string, Face> = Object.create(null)
  const object = (v: unknown): v is LayoutData => !!v && typeof v === 'object' && !Array.isArray(v)
  const existing = layoutRecord(data[faceKey])
  const links = new Set<string>()
  for (const [key, board] of Object.entries(data)) {
    if (!key.startsWith('noven.sp3:') || key !== layoutStorageKey(data, key) || !object(board) || !object(board.layout)) continue
    for (const list of Object.values(board.layout)) {
      if (!Array.isArray(list)) continue
      for (const row of list) {
        if (!object(row) || typeof row.id !== 'string') continue
        if (row.isPortal) { links.add(row.id); continue }
        if (typeof row.displayTitle === 'string' && row.displayTitle) {
          ;(book[row.id] ??= {}).label = row.displayTitle
          delete row.displayTitle
        }
        // coverUrl was a cached preview. Only explicit cover overrides belong to the author.
      }
    }
  }
  for (const [key, media] of Object.entries(data)) {
    if (!key.startsWith('noven.sp3.media:') || key !== layoutStorageKey(data, key) || !object(media)) continue
    for (const [name, value] of Object.entries(media)) {
      if (!name.startsWith('cover:') || typeof value !== 'string' || !value) continue
      const id = name.slice(6)
      if (!id || links.has(id)) continue
      ;(book[id] ??= {}).cover = value
      delete media[name]
    }
  }
  for (const [id, face] of Object.entries(book)) {
    book[id] = { ...face, ...layoutRecord(Object.hasOwn(existing, id) ? existing[id] : undefined) }
  }
  if (Object.keys(book).length) data[faceKey] = { ...existing, ...book }
}
