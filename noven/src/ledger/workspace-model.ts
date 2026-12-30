/** Shared rules for project listings, the tree, room projections and tool targets. */
export const observedFolderLimit = 18
export const trashBatchLimit = 100
/** Project-relative address shared by the layout reader, writer and document service. */
export const projectLayoutPath = '.noven/spatial-layout.json'

/**
 * [设计意图] 大厅改过存储键，打开旧作品不迁移。读和改都选同一个现存记录。
 * 两份并存时沿用当前键，保留旧记录但不把它算成另一个原件，不按时间猜哪份更好。
 * @param store Project layout snapshot.
 * @param key Requested board or media key, including its scope.
 * @returns The single key holding this scope, or its current spelling for new scopes.
 */
export function layoutStorageKey(store: Readonly<Record<string, unknown>>, key: string): string {
  const match = /^(noven\.sp3(?:\.media)?:)(?:root|ws):/u.exec(key)
  if (!match) return key
  const root = key.slice(match[0].length)
  const current = match[1] + 'ws:' + root
  const older = match[1] + 'root:' + root
  return !Object.hasOwn(store, current) && Object.hasOwn(store, older) ? older : current
}

/** A folder is a room only when explicitly enabled. */
export interface FolderThemeMeta {
  readonly enabled: boolean
  readonly title?: string
  readonly sky?: string
  readonly avatar?: string
  readonly spokes?: readonly string[]
  /** Explicit opt-outs. An unlisted new folder is a desk by default. */
  readonly omittedSpokes?: readonly string[]
  /** Legacy declaration field retained on disk. No folder names are reserved. */
  readonly draft?: boolean
}

/** An item that the tree cannot safely enumerate, with its exact project-relative location. */
export interface InventoryIssue {
  readonly path: string
  readonly reason: 'permission' | 'name'
}

/** Project path bound to a specific physical selection. */
export interface WorkspaceFile {
  readonly path: string
  readonly fileId?: string
  readonly unavailable?: boolean
}

/**
 * [设计意图] 用户选的是原件，路径只是上一次看见它的位置。
 * 初次从地址打开时记住编号。改名后只跟随唯一匹配，原处若仍是本人则优先原处。
 * 暂时失联时保留选择和草稿。原件未回来前，即使同名文件内容相同也不能接替。
 * @param selected Original file or folder, or an explicit address on first open.
 * @param rows Current visible inventory for the same project.
 * @param kind An old folder cannot turn into a file or vice versa.
 * @returns A display address, including a marker when the selected work is absent.
 */
export function locateWorkspaceEntry(
  selected: WorkspaceFile, rows: readonly Pick<WorkspaceEntry, 'path' | 'fileId' | 'dir'>[], kind: 'file' | 'folder' = 'file',
): WorkspaceFile {
  const { path, fileId } = selected
  const accepts = (row: typeof rows[number]) => !!row.dir === (kind === 'folder')
  const here = rows.find(row => accepts(row) && row.path === path)
  if (!fileId) return here?.fileId ? { path, fileId: here.fileId } : { path }
  if (here?.fileId === fileId) return { path, fileId }
  const matches = rows.filter(row => accepts(row) && row.fileId === fileId)
  return matches.length === 1 ? { path: matches[0]!.path, fileId } : { path, fileId, unavailable: true }
}

/** A real folder chosen before creating or importing an original. */
export interface FolderTarget {
  readonly path: string
  readonly fileId: string
}

/** Common file or directory information used by the tree and board. */
export interface WorkspaceEntry {
  /** Display inventories use the filesystem change time to reject a replacement before aiming. */
  readonly changedAt?: number
  readonly mtime?: number
  readonly bytes?: number
  readonly fileId?: string
  readonly path: string
  readonly title: string
  readonly dir?: boolean
  readonly theme?: FolderThemeMeta
  readonly hidden?: boolean
  /** Keep this entry in the tree without placing the original on its desk. */
  readonly treeOnly?: boolean
  readonly excerpt?: string
  /** An explicitly declared, directly editable card, independent of its folder. */
  readonly card?: true
}

/** @returns Whether the file header declares a card. Never grants script privileges. */
export function isCardDocument(header: string): boolean {
  return header.slice(0, 512).includes('<meta name="noven-module" content="card">')
}

/** @returns Only explicitly shared styles from the head. No content or executable code. */
export function cardDesign(text: string): string {
  if (!isCardDocument(text)) return ''
  const head = text.split(/<\/head\s*>/iu, 1)[0] ?? ''
  return Array.from(head.matchAll(/<style data-noven-design(?:="")?>([\s\S]*?)<\/style\s*>/giu),
    m => m[1]!.replaceAll('<', '\\3c ')).join('\n')
}

/**
 * Any real child folder can become a room. The hall cannot.
 * @param name - Candidate folder name or the empty project root.
 * @returns Whether this folder can be declared as a room.
 */
export function canHostTheme(name: string): boolean {
  return !!name
}

/**
 * @param theme Declaration containing the ordered child desks.
 * @param available Direct ordinary directories in inventory order, if resolving the live tab strip.
 * @returns Manual order followed by newly discovered desks, minus explicit opt-outs.
 */
export function spokeNames(theme: FolderThemeMeta | undefined, available: readonly string[] = []): string[] {
  const names = new Set([...(theme?.spokes ?? []), ...available])
  for (const name of theme?.omittedSpokes ?? []) names.delete(name)
  return [...names]
}

/**
 * Extract the final project-relative path component.
 * @param path Project-relative path to the selected entry.
 * @returns Exact final segment of a slash-separated project path.
 */
export function leaf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * Find the folder that directly contains a project entry.
 * @param path Project-relative path to the selected entry.
 * @returns The parent of a project path or the empty string for the hall.
 */
export function parentDir(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')))
}

/**
 * A directory keeps one layout when a theme adds or releases a tab.
 * @param path Visible directory path, or the empty project root.
 * @param folder Declaration on that directory.
 * @param parent Declaration on its immediate parent only.
 * @returns The owner of this directory's single desk.
 */
export function directoryDeskOwner(path: string, folder?: FolderThemeMeta, parent?: FolderThemeMeta): string {
  const outer = parentDir(path)
  return outer && parent?.enabled && !folder?.enabled && !parent.omittedSpokes?.includes(leaf(path)) ? outer : path
}

/**
 * [设计意图] 文件树和桌面共享一份目录事实。一级普通目录默认成为工作台，保留作者排过的顺序和明确收起的选择。
 * 尾页就是房间，子主题用跳转卡进入。仅投影直属项，避免后代越层、同件分身。收起不删除排版。
 * 索引只保留本次清单的对象，磁盘更新后随清单一起更换。
 * @param rows Complete immutable inventory for one project.
 */
export class WorkspaceIndex<T extends WorkspaceEntry> {
  /** Visible entries indexed by their exact project-relative paths. */
  readonly byPath = new Map<string, T>()
  /** Direct references to the scan rows, shared by search, file picker and board. */
  readonly visible: readonly T[]
  /** Entries a user can restore from the hidden items menu. */
  readonly hidden: readonly T[]
  private readonly children = new Map<string, T[]>()
  private readonly connections = new Map<string, T[]>()

  constructor(rows: readonly T[]) {
    const visible: T[] = []
    const hidden: T[] = []
    for (const row of rows) {
      if (row.hidden) {
        hidden.push(row)
        continue
      }
      visible.push(row)
      this.byPath.set(row.path, row)
      const parent = parentDir(row.path)
      const items = this.children.get(parent)
      if (items) items.push(row)
      else this.children.set(parent, [row])
    }
    this.visible = visible
    this.hidden = hidden
  }

  /**
   * Direct, visible children only.
   * @param folder Project-relative folder path or an empty string for the hall.
   * @returns The selected folder's direct entries.
   */
  contents(folder: string): readonly T[] {
    return this.children.get(folder) ?? []
  }

  /** Can this original appear on the desk of its own parent? */
  canTogglePlacement(path: string): boolean {
    const parent = parentDir(path)
    return this.byPath.has(path) && (!parent || !!this.byPath.get(parent)?.dir)
  }

  /** Visible originals on the requested desk, with the hall's initial display priority. */
  deskEntries(desk: string): readonly T[] {
    if (desk && !this.byPath.get(desk)?.dir) return []
    const items = this.contents(desk).filter(row => !row.treeOnly)
    if (desk) return items
    const rank = (row: T) => this.isTheme(row.path) ? 0 : row.dir ? 1 : 2
    return items.sort((a, b) => rank(a) - rank(b))
  }

  /** Resolve the visible folder's owning board, without promoting an ordinary folder to a theme. */
  deskOwner(path: string): string {
    const folder = this.byPath.get(path)
    return folder?.dir ? directoryDeskOwner(path, folder.theme, this.byPath.get(parentDir(path))?.theme) : path
  }

  /** The final tab is the room's real directory. It never becomes a child of itself. */
  desks(room: string): readonly T[] {
    const folder = this.byPath.get(room)
    if (!folder?.dir || this.deskOwner(room) !== room) return []
    return this.isTheme(room) ? [...this.spokes(room), folder] : [folder]
  }

  /**
   * A folder's declaration alone decides room status.
   * @param path Project-relative path to the selected entry.
   * @returns Whether the directory carries an active room declaration.
   */
  isTheme(path: string): boolean {
    const row = this.byPath.get(path)
    return !!row?.dir && row.theme?.enabled === true && canHostTheme(leaf(path))
  }

  /**
   * Direct ordinary folders are desks unless explicitly disconnected. Subrooms retain their own boards.
   * @param room Project-relative path of the room.
   * @returns Connected first-level folders still present in this room.
   */
  spokes(room: string): readonly T[] {
    const known = this.connections.get(room)
    if (known) return known
    if (!this.isTheme(room)) return []
    const dirs: T[] = []
    const candidates = this.contents(room).filter(row => row.dir && !this.isTheme(row.path)).map(row => leaf(row.path))
    for (const name of spokeNames(this.byPath.get(room)?.theme, candidates)) {
      const row = this.byPath.get(room + '/' + name)
      if (row?.dir && parentDir(row.path) === room && !this.isTheme(row.path)) dirs.push(row)
    }
    this.connections.set(room, dirs)
    return dirs
  }

  /**
   * Find the nearest room containing an object, excluding the object itself.
   * @param path Project-relative path to the selected entry.
   * @returns The nearest enclosing room or null outside any room.
   */
  roomOf(path: string): string | null {
    let parent = parentDir(path)
    while (parent) {
      if (this.isTheme(parent)) return parent
      parent = parentDir(parent)
    }
    return null
  }

  /**
   * Returns the actual connected ancestor of a folder or file, if any.
   * @param room Project-relative path of the room.
   * @param path Project-relative path to the selected entry.
   * @returns The connected desk containing this entry, if any.
   */
  spokeOf(room: string, path: string): T | undefined {
    if (!path.startsWith(room + '/')) return undefined
    const boundary = path.indexOf('/', room.length + 1)
    const child = boundary < 0 ? path : path.slice(0, boundary)
    return this.spokes(room).find(row => row.path === child)
  }
}

/** One project scan. Parentage is derived from paths, never sent as nested copies. */
export interface WorkspaceSnapshot {
  readonly scope?: string
  readonly revision: string
  readonly entries: readonly WorkspaceEntry[]
  readonly issues?: readonly InventoryIssue[]
  readonly preview?: true
  readonly failed?: true
}

const indexes = new WeakMap<readonly WorkspaceEntry[], WorkspaceIndex<WorkspaceEntry>>()
const empty = new WorkspaceIndex<WorkspaceEntry>([])

/**
 * [设计意图] 同一份文件清单只建立一次目录索引。树、画布、搜索共用行对象。
 * 没有清单时仅返回空视图，不能用来判定项目为空。刷新只替换快照，不修改旧行。
 * @param snapshot Current scan or the last display-only preview for this project.
 * @returns The index belonging to this immutable set of files.
 */
export function workspaceIndex(snapshot?: WorkspaceSnapshot): WorkspaceIndex<WorkspaceEntry> {
  if (!snapshot) return empty
  const { entries } = snapshot
  let index = indexes.get(entries)
  if (!index) {
    index = new WorkspaceIndex(entries)
    indexes.set(entries, index)
  }
  return index
}

/** The ID belongs to a specific discarded object, including its descendants. */
export interface ProjectTrashItem {
  readonly id: string
  readonly recoverOnly?: true
  readonly web?: string
  /** Identity of the held object, absent on earlier receipts. */
  readonly fileId?: string
  /** Real directory the item left, even when an external editor renames it. */
  readonly parentId?: string
  readonly name: string
  readonly originPath: string
  readonly isDir: boolean
  readonly trashedAt: number
  readonly connected?: boolean
  readonly position?: number
  readonly view?: string
}

export * from './workspace-reference.ts'

/** Files and their initial placement in a new room. These values are not a persistent template binding. */
export interface InitialTheme {
  readonly header?: 'panorama' | 'wash'
  readonly modules: readonly {
    readonly spoke: string
    readonly label: string
    readonly content: string
    readonly icon: string
    readonly rect: { col: number; row: number; w: number; h: number }
  }[]
}
