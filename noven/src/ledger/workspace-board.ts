/** One browser-safe projection for real project rows, rooms, links and web stickers. */
import { layoutStorageKey, type WorkspaceEntry, type WorkspaceIndex } from './workspace-model.ts'
import { webSticker } from './web-sticker.ts'
export { webSticker } from './web-sticker.ts'
import { stickerFace, type Illustration } from './sticker-faces.ts'
export * from './sticker-faces.ts'
import { classifyWorkspaceFile } from './file-kind.ts'
import { placeNewItems, spatialGrid } from './spatial-grid.ts'
export * from './file-kind.ts'
export * from './launch-files.ts'
export * from './layout-changes.ts'
export * from './spatial-grid.ts'

/** Display data for one selectable desk tab. */
export interface SpatialCapPayload {
  readonly fileId?: string
  /** A room is always visible last. Only child tabs can be lifted or reordered. */
  readonly tail?: boolean
  readonly folderPath?: string
  readonly id: string
  readonly label: string
  readonly icon: string
  readonly custom?: boolean
}

/** A promoted folder starts on all originals. Authored desk order keeps its chosen first tab. */
export function initialDesk(caps: readonly SpatialCapPayload[], room?: WorkspaceEntry) {
  return room?.theme?.enabled && !room.theme.spokes?.length ? caps.at(-1) : caps[0]
}

/** A projected sticker with geometry and an optional reference to its original. */
export interface DeskTile {
  readonly illustration?: Illustration
  readonly displayTitle?: string
  readonly fileKind?: string
  readonly folderPath?: string
  readonly isTheme?: boolean
  readonly id: string
  readonly title: string
  readonly subtitle?: string
  readonly excerpt?: string
  readonly coverUrl?: string
  readonly images?: readonly string[]
  readonly col: number
  readonly row: number
  readonly w: number
  readonly h: number
  readonly entityKind?: 'workbench.stage' | 'workspace.doc' | 'folder.dir' | 'web.url'
  readonly path?: string
  readonly url?: string
  readonly locked?: boolean
  readonly custom?: boolean
  readonly isPortal?: boolean
  readonly fileId?: string
  readonly unavailable?: boolean
  readonly unverified?: boolean
  readonly trashId?: string
  readonly portalTarget?: { readonly kind: 'sticker' | 'capsule'; readonly id: string; readonly fileId?: string; readonly capId?: string; readonly trashId?: string }
}


/** Distinguishes a full project hall from a room with connected desks. */
export type SpatialViewMode = 'project-home' | 'theme-room' | 'folder-desk'
/** The desk selection and visible placements for one layout scope. */
export interface DeskBoard {
  readonly scopeId: string
  readonly viewMode: SpatialViewMode
  readonly isEmptyHall: boolean
  readonly folderPath?: string
  readonly activeCap: string
  readonly caps: readonly SpatialCapPayload[]
  readonly entitiesByCap: Record<string, DeskTile[]>
  readonly observed: Record<string, string>
  readonly hidden: string[]
  readonly tuckedByCap?: Record<string, DeskTile[]>
  readonly projected: true
}

type TileInput = Omit<DeskTile, 'col' | 'row'>
type Describe = (tile: TileInput, row: WorkspaceEntry) => TileInput

/**
 * Prepare a sticker's content before choosing its grid position.
 * @param index Visible project entries.
 * @param row One physical file or folder.
 * @param wide Whether a theme has a wide cover on this desk.
 * @param describe Optional renderer for preview details, never the source of identity.
 * @returns Default placement size and reference before seating.
 */
export function describeTile(index: WorkspaceIndex<WorkspaceEntry>, row: WorkspaceEntry, wide = false, describe?: Describe): TileInput {
  const theme = index.isTheme(row.path)
  const tile: TileInput = row.dir ? {
    id: 'dir-' + row.path, folderPath: row.path, isTheme: theme,
    title: theme && row.theme?.title ? row.theme.title : row.title,
    entityKind: 'folder.dir',
    w: theme && wide ? 6 : 4, h: theme ? 3 : 2,
    ...(theme && row.theme?.sky ? { coverUrl: row.theme.sky } : {}),
  } : {
    id: 'file-' + row.path, title: row.title, path: row.path, subtitle: row.path,
    fileKind: classifyWorkspaceFile(row.path), entityKind: 'workspace.doc',
    ...(row.excerpt ? { excerpt: row.excerpt } : {}), w: 4, h: 2,
  }
  const view = describe?.(tile, row) ?? tile
  return row.fileId ? { ...view, fileId: row.fileId } : view
}

/**
 * Render one shortcut without the original's editable address.
 * @param source Resolved real sticker.
 * @param id Identity local to the desk.
 * @param portalTarget Destination retained when the original moves.
 * @returns The same content and face, with a separate placement identifier.
 */
export function shortcutTile(source: DeskTile, id: string, portalTarget: NonNullable<DeskTile['portalTarget']> = stickerTarget(source)): DeskTile {
  const { path, folderPath, ...view } = source
  const subtitle = source.subtitle ?? path ?? folderPath
  return { ...view, id, isPortal: true, portalTarget, ...(subtitle && { subtitle }) }
}

function recordOf(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {}
}

interface BoardOptions {
  readonly room?: string | undefined
  readonly describe?: Describe
  readonly store?: Readonly<Record<string, unknown>> | undefined
  readonly trash?: readonly { id: string }[] | undefined
}

function webTile(row: Record<string, unknown>, held?: string): DeskTile | undefined {
  if (row.isPortal || row.entityKind !== 'web.url' || typeof row.id !== 'string') return
  const site = webSticker(row.id, row.url, row.title)
  if (!site || !held) return site
  const { url: _url, ...view } = site
  return { ...view, unavailable: true, trashId: held }
}

/**
 * Index web stickers in the requested layout scope for link resolution.
 * @param persisted Layout records for this project.
 * @returns Live web originals by ID. Ambiguous IDs are ineligible as link targets.
 */
export function webSources(persisted: Readonly<Record<string, unknown>> = {}): Map<string, DeskTile | undefined> {
  const sources = new Map<string, DeskTile | undefined>()
  function add(raw: unknown, board?: string) {
    for (const [cap, list] of Object.entries(recordOf(raw))) {
      const held = /^(?:dir-|noven\.sp3:dir:)\.noven\/trash\/([^/]+)\//.exec(cap)?.[1]
        ?? /^(?:dir-|noven\.sp3:dir:)\.noven\/trash\/([^/]+)\//.exec(board ?? '')?.[1]
      if (!Array.isArray(list)) continue
      for (const entry of list) {
        const tile = webTile(recordOf(entry), held)
        if (tile) sources.set(tile.id, sources.has(tile.id) ? undefined : tile)
      }
    }
  }
  for (const [key, board] of Object.entries(persisted)) {
    if (!key.startsWith('noven.sp3:') || key !== layoutStorageKey(persisted, key)) continue
    add(recordOf(board).layout, key)
  }
  return sources
}

/**
 * [设计意图] 右键、粘贴、树和助手同样从本次项目清单找原件。剪贴板只记身份，不带走私有排版。
 * 真实文件检查名称和身份，网页检查唯一性和回收状态。失效时不从剪贴板复活旧内容。
 * @param index Current physical project.
 * @param store Current layout including web originals.
 * @param id Source sticker ID supplied by the caller.
 * @param expected Identity captured earlier by a user action, if any.
 * @returns A fresh original with its default size, never an existing shortcut.
 */
export function linkSource(index: WorkspaceIndex<WorkspaceEntry>, store: Readonly<Record<string, unknown>>, id: string, expected?: { fileId?: string | undefined }): DeskTile | undefined {
  if (!id.startsWith('file-') && !id.startsWith('dir-')) {
    const site = webSources(store).get(id)
    return site?.url && !expected?.fileId ? site : undefined
  }
  const row = index.byPath.get(id.slice(id.startsWith('dir-') ? 4 : 5))
  if (!row || (expected && (!expected.fileId || expected.fileId !== row.fileId))) return
  const source = describeTile(index, row)
  if (source.id === id) return { ...source, col: 0, row: 0 }
}

/**
 * A link binds to the original, never a copy of its path or web page.
 * @param source - The original on its own desk.
 * @returns The address shared by links and the selected sticker.
 */
export function stickerTarget(source: Pick<DeskTile, 'id' | 'fileId'>): { readonly kind: 'sticker'; readonly id: string; readonly fileId?: string } {
  const { id, fileId } = source
  return { kind: 'sticker', id, ...(fileId && { fileId }) }
}

/** Read geometry and reference fields only. A placement never supplies an original's face. */
function placementsForVisibility(value:unknown):[string,string][]{
  if(!Array.isArray(value))return []
  return value.flatMap(raw=>{const row=recordOf(raw);return typeof row.id==='string'&&typeof row.tucked==='string'?[[row.id,row.tucked]]:[]})
}
function placements(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap(raw => {
    const row = recordOf(raw)
    if (typeof row.id !== 'string' || row.id.startsWith('sk-')) return []
    const ref = recordOf(row.portalTarget)
    const portalTarget = (ref.kind === 'sticker' || ref.kind === 'capsule') && typeof ref.id === 'string'
      ? { kind: ref.kind, id: ref.id, ...(typeof ref.fileId === 'string' && { fileId: ref.fileId }),
        ...(typeof ref.capId === 'string' && { capId: ref.capId }), ...(typeof ref.trashId === 'string' && { trashId: ref.trashId }) } as const
      : undefined
    return [{ id: row.id, title: typeof row.title === 'string' ? row.title : row.id,
      url: row.url, entityKind: row.entityKind, locked: row.locked === true, custom: row.custom === true,
      isPortal: row.isPortal === true, portalTarget, w: row.w, h: row.h, col: row.col, row: row.row }]
  })
}

type Placement = ReturnType<typeof placements>[number]

function position(tile: TileInput, saved?: Placement): DeskTile {
  const size = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback
  const w = size(saved?.w, tile.w, 1, spatialGrid.columns)
  return { ...tile, w, h: size(saved?.h, tile.h, 1, spatialGrid.maxHeight),
    col: size(saved?.col, 0, 0, spatialGrid.columns - w), row: size(saved?.row, 0, 0, spatialGrid.maxRow),
    ...(saved && { locked: saved.locked, custom: saved.custom }) }
}

/**
 * [设计意图] 树、使用者和助手以同一份目录清单判断桌面内容。每件原件只生成一份卡面。
 * 大厅与主题尾页各列直属内容，独立页签另列自己的直属内容，链接只取目标的内容和卡面，最后排一次位置。
 * 失联时保留链接，不允许读取旧地址或让同名替代品接管。
 * @param index Shared directory lookup.
 * @param root Project root.
 * @param title Title of the project hall.
 * @param options Room, saved layout, trash and optional browser previews.
 * @returns The current visible desks and the original identities the author saw.
 */
export function workspaceBoard(index: WorkspaceIndex<WorkspaceEntry>, root: string, title: string, options: BoardOptions = {}): DeskBoard {
  const { room: requested = '', store = {}, describe, trash } = options
  const room = index.deskOwner(requested)
  const themeRoom = index.isTheme(room)
  const scopeId = room ? 'dir:' + room : 'ws:' + root
  const saved = recordOf(store[layoutStorageKey(store, 'noven.sp3:' + scopeId)])
  const layout = recordOf(saved.layout)
  const observed: Record<string, string> = Object.create(null)
  const entitiesByCap: Record<string, DeskTile[]> = Object.create(null)
  const tuckedByCap: Record<string,DeskTile[]> = Object.create(null)
  const originals = new Map<string, DeskTile>()
  const observe = (path: string, id?: string) => { if (id) observed[path] = id }
  if (room) observe(room, index.byPath.get(room)?.fileId)

  const caps: SpatialCapPayload[] = room ? index.desks(room).map(dir => {
    observe(dir.path, dir.fileId)
    const tail = themeRoom && dir.path === room
    return { id: 'dir-' + dir.path, ...(dir.fileId && { fileId: dir.fileId }), label: dir.title,
      icon: dir.path === room ? 'folder' : 'layers', ...(themeRoom && { tail }), folderPath: dir.path }
  }) : [{ id: 'workspace-board', label: title, icon: 'layers' }]
  const first = initialDesk(caps, room ? index.byPath.get(room) : undefined)
  const preferred = requested === room ? saved.activeCap : 'dir-' + requested
  const activeCap = caps.find(cap => cap.id === preferred)?.id ?? first?.id ?? ''

  function withFace(tile: TileInput): DeskTile {
    const face = stickerFace(store, tile.id)
    const { coverUrl, ...rest } = tile
    const cover = face.cover ?? coverUrl
    return { ...rest, col: 0, row: 0,
      ...(face.illustration && { illustration: face.illustration }),
      ...(face.label && { displayTitle: face.label, title: face.label }),
      ...(cover && cover !== '__none__' && { coverUrl: cover }) }
  }
  function original(tile: TileInput): DeskTile {
    const result = withFace(tile)
    originals.set(tile.id, result)
    return result
  }
  const themes = new Set(index.contents(room || '').filter(row => index.isTheme(row.path)))
  function file(row: WorkspaceEntry): DeskTile {
    const id = (row.dir ? 'dir-' : 'file-') + row.path
    return originals.get(id) ?? original(describeTile(index, row, themes.size <= 2 && themes.has(row), describe))
  }
  let sites: ReturnType<typeof webSources> | undefined
  function linked(item: Placement, ref: NonNullable<DeskTile['portalTarget']>): DeskTile {
    const path = /^(file|dir)-(.+)$/.exec(ref.id)
    const row = path && index.byPath.get(path[2]!)
    const web = path ? undefined : (sites ??= webSources(store)).get(ref.id)
    const held = /^(?:file-|dir-)\.noven\/trash\/([^/]+)\//.exec(ref.id)?.[1] ?? ref.trashId ?? web?.trashId
    let source: DeskTile | undefined
    if (!held && ref.kind === 'capsule') {
      const cap = caps.find(c => c.id === ref.id && c.fileId === ref.fileId)
      if (cap) source = withFace({ id: cap.id, title: cap.label, w: 4, h: 2 })
    } else if (!held && row && !!row.dir === (path?.[1] === 'dir') && row.fileId === ref.fileId) {
      source = file(row)
      observe(row.path, row.fileId)
    } else if (!held && web?.url && !ref.fileId) {
      source = originals.get(web.id) ?? original(web)
    }
    if (source) return shortcutTile(source, item.id, ref)
    return { id: item.id, title: item.title, col: 0, row: 0, w: 4, h: 2, isPortal: true, portalTarget: ref,
      unavailable: true, ...(!held && row && { unverified: true }),
      ...(held && trash?.some(t => t.id === held) && { trashId: held }) }
  }

  for (const cap of caps) {
    const rows = placements(layout[cap.id])
    const positions = new Map(rows.filter(item => !item.isPortal).map(item => [item.id, item]))
    const entries = index.deskEntries(cap.folderPath ?? '')
    // A hidden placement belongs to this page and the verified original, never its replacement.
    const tucked = tuckedByCap[cap.id] = [] as DeskTile[]
    const tuckedIds = new Map(placementsForVisibility(layout[cap.id]))
    const tiles = entries.map(entry => {
      observe(entry.path, entry.fileId)
      const tile = file(entry)
      return position(tile, positions.get(tile.id))
    })
    const seen = new Set(tiles.map(tile => tile.id))
    for(let i=tiles.length-1;i>=0;i--){
      const tile=tiles[i]!
      if(tile.fileId && tuckedIds.get(tile.id)===tile.fileId){
        tucked.unshift(tile)
        tiles.splice(i,1)
      }
    }
    for (const item of rows) {
      if (seen.has(item.id)) continue
      if (item.isPortal && item.portalTarget) tiles.push(position(linked(item, item.portalTarget), item))
      else {
        const extra = webTile(item) ?? (item.entityKind === 'workbench.stage'
          ? { id: item.id, title: item.title, w: 4, h: 2, entityKind: 'workbench.stage' as const } : undefined)
        if (!extra) continue
        tiles.push(position(original(extra), item))
      }
      seen.add(item.id)
    }
    placeNewItems(tiles, new Set(rows.filter(item => Number.isFinite(item.col) && Number.isFinite(item.row)).map(item => item.id)))
    entitiesByCap[cap.id] = tiles
  }
  const hidden = Array.isArray(saved.hidden) ? saved.hidden.filter((key): key is string => typeof key === 'string') : []
  return { scopeId, viewMode: themeRoom ? 'theme-room' : room ? 'folder-desk' : 'project-home', ...(room && { folderPath: room }),
    isEmptyHall: !room && !index.contents('').length && !entitiesByCap[activeCap]?.length, caps, entitiesByCap, tuckedByCap, activeCap, observed, hidden, projected: true }
}
