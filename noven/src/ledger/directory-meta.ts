/** A directory owns its view preferences and explicit theme membership. */
import { readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { invalidEntry, projectDirectoryId, projectFolderName, projectParts, readProjectText, replaceProjectText, type AuthorizePublication } from './project-files.ts'

import { canHostTheme, locateWorkspaceEntry, type FolderThemeMeta } from './workspace-model.ts'

/** Reading for display never implies permission to replace a broken declaration. */
export interface DirectoryMeta {
  readonly view: Record<string, string>
  readonly theme?: FolderThemeMeta
}

interface Declaration extends DirectoryMeta {
  readonly dir: string
  readonly raw: string | null
  readonly fields: Record<string, unknown>
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function stringMap(value: unknown): value is Record<string, string> {
  return record(value) && Object.values(value).every(item => typeof item === 'string')
}

function validateTheme(theme: unknown): asserts theme is FolderThemeMeta | undefined {
  if (theme !== undefined) {
    if (!record(theme) || typeof theme.enabled !== 'boolean') throw invalidEntry('Invalid theme')
    for (const k of ['title', 'sky', 'avatar']) if (theme[k] !== undefined && typeof theme[k] !== 'string') throw invalidEntry('Invalid theme field')
    if (theme.draft !== undefined && typeof theme.draft !== 'boolean') throw invalidEntry('Invalid draft setting')
    for (const list of [theme.spokes, theme.omittedSpokes]) {
      if (list !== undefined && (!Array.isArray(list) || list.some(name => projectParts(name).length !== 1))) throw invalidEntry('Invalid theme connections')
    }
  }
}

/**
 * [设计意图] 排过的页签和主动取消的页签都记住目录身份，改名后不把选择误套给同名新目录。
 * 只在原名不符时查看同级目录，不跟随符号链接，不回写用户文件。外部复制整间房或换机器时，
 * 原目录编号已经失效，按随房间携带的名字打开，下一次明确编辑连线时再记住当地的原件。
 */
async function connectedTheme(dir: string, theme: FolderThemeMeta, targets: unknown): Promise<FolderThemeMeta> {
  if (!record(targets) || !stringMap(targets.children)
    || !targets.parent || targets.parent !== await projectDirectoryId(dir)) return theme
  const identity = (name: string) => projectDirectoryId(join(dir, name)).catch(() => null)
  let siblings: { path: string; fileId: string; dir: true }[] | undefined
  const names = new Map<string, string>()
  for (const name of [...theme.spokes ?? [], ...theme.omittedSpokes ?? []]) {
    const fileId = Object.hasOwn(targets.children, name) && targets.children[name]
    if (!fileId || await identity(name) === fileId) {
      names.set(name, name)
      continue
    }
    if (!siblings) {
      siblings = []
      for (const item of await readdir(dir, { withFileTypes: true })) {
        if (!item.isDirectory() || !projectFolderName(item.name)) continue
        const id = await identity(item.name)
        if (id) siblings.push({ path: item.name, fileId: id, dir: true })
      }
    }
    const target = locateWorkspaceEntry({ path: name, fileId }, siblings, 'folder')
    if (!target.unavailable) names.set(name, target.path)
  }
  const resolved = (list: readonly string[]) => [...new Set(list.flatMap(name => names.get(name) ?? []))]
  return { ...theme, ...(theme.spokes && { spokes: resolved(theme.spokes) }),
    ...(theme.omittedSpokes && { omittedSpokes: resolved(theme.omittedSpokes) }) }
}

/**
 * Load editable directory metadata together with the text used for conflict detection.
 * @param root The hall cannot itself be a theme.
 * @param dir Checked real directory.
 * @returns Original declaration with fields preserved for a conditional update.
 * @throws On invalid, inaccessible or symbolic declarations. Only absence is empty.
 */
export async function readDeclaration(root: string, dir: string): Promise<Declaration> {
  const raw = await readProjectText(join(dir, '.noven.json'))
  const fields: unknown = raw === null ? {} : JSON.parse(raw)
  if (!record(fields)) throw invalidEntry('Invalid folder declaration')
  // Keep historical fields byte-for-byte on read. They cannot turn a hall into a room.
  const { view } = fields
  const theme = canHostTheme(dir === root ? '' : basename(dir)) ? fields.theme : undefined
  if (view !== undefined && !stringMap(view)) throw invalidEntry('Invalid view')
  validateTheme(theme)
  return { dir, raw, fields, view: view ?? {}, ...(theme && { theme: await connectedTheme(dir, theme, fields.spokeTargets) }) }
}

/**
 * Read the display rules for a directory without creating a declaration.
 * @param root The hall cannot itself be a theme.
 * @param dir Checked real directory being listed.
 * @returns Only display fields. Bad metadata must not prevent opening ordinary files.
 */
export async function readDirMeta(root: string, dir: string): Promise<DirectoryMeta> {
  try {
    const { view, theme } = await readDeclaration(root, dir)
    return { view, ...(theme && { theme }) }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return { view: {} }
  }
}

/**
 * Tab mutations outside a scan need only the immediate ordinary children of the room.
 * @returns The same candidate names and order used by the live inventory.
 */
export async function deskCandidates(root: string, dir: string, view: DirectoryMeta['view']): Promise<string[]> {
  const names: string[] = []
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (!item.isDirectory() || !projectFolderName(item.name) || view[item.name] === 'hidden') continue
    if (!(await readDirMeta(root, join(dir, item.name))).theme?.enabled) names.push(item.name)
  }
  return names.sort((a, b) => a.localeCompare(b))
}

/**
 * Apply the requested changes while retaining independent fields in the declaration.
 * @param base Original declaration from this same checked folder.
 * @param change Changed top-level fields. A partial theme edit keeps all other fields.
 * @returns Committed content for use by a rollback or a following edit.
 */
export async function editDeclaration(base: Declaration, change: { theme?: Partial<FolderThemeMeta>; view?: Record<string, string> }, authorize?: AuthorizePublication): Promise<string> {
  const fields: Record<string, unknown> = {
    ...base.fields,
    ...(change.theme ? { theme: { ...base.theme, ...change.theme } } : {}),
    ...(change.view ? { view: change.view } : {}),
  }
  if (change.theme?.spokes || change.theme?.omittedSpokes) {
    const theme = { ...base.theme, ...change.theme }
    const children = new Map<string, string>()
    for (const name of [...theme.spokes ?? [], ...theme.omittedSpokes ?? []]) {
      const id = await projectDirectoryId(join(base.dir, name))
      if (id) children.set(name, id)
    }
    if (children.size) fields.spokeTargets = { parent: await projectDirectoryId(base.dir), children: Object.fromEntries(children) }
    else delete fields.spokeTargets
  }
  const text = JSON.stringify(fields, null, 2) + '\n'
  if (text !== base.raw) await replaceProjectText(join(base.dir, '.noven.json'), base.raw, text, { authorize })
  return text
}

/**
 * [设计意图] 复制房间时，用人眼前的连线给副本绑定自己的子目录。
 * 只改已经携带连线编号的有效门牌。未知格式、损坏记录和普通目录的内容按原字节保留。
 * @param source Original room, already verified by the copy traversal.
 * @param target Unpublished copy after all its children are present.
 */
export async function copyThemeConnections(source: string, target: string) {
  const base = await readDeclaration('', source).catch(error => {
    if (!(error instanceof SyntaxError) && error.code !== 'EINVAL') throw error
    return undefined
  })
  if (!base?.theme || !record(base.fields.spokeTargets)) return
  await editDeclaration({ ...base, dir: target }, { theme: base.theme })
}

/**
 * Update membership and visibility of a direct child after a confirmed move.
 * @param root Project owning the child.
 * @param dir Checked directory hosting the entry before the move.
 * @param oldName Exact previous leaf.
 * @param nextName New leaf in the same parent, or undefined on departure.
 * @returns A deferred write so all metadata can be checked before moving.
 */
export async function prepareChildChange(root: string, dir: string, oldName: string, nextName?: string): Promise<{ connected: boolean; hidden: boolean } & import('./project-mutations.ts').ProjectChange> {
  const base = await readDeclaration(root, dir)
  const view = { ...base.view }
  const changedView = Object.hasOwn(view, oldName)
  if (changedView) {
    if (nextName) Object.defineProperty(view, nextName, { value: view[oldName], enumerable: true, configurable: true })
    delete view[oldName]
  }
  const connected = base.theme?.spokes?.includes(oldName) === true
  const omitted = base.theme?.omittedSpokes?.includes(oldName) === true
  let saved: string | undefined
  return {
    connected, hidden: base.view[oldName] === 'hidden',
    async commit() {
      if (!connected && !omitted && !changedView) return
      const renamed = (list: readonly string[] = []) =>
        [...new Set(list.flatMap(name => name !== oldName ? [name] : nextName ? [nextName] : []))]
      saved = await editDeclaration(base, {
        ...(changedView ? { view } : {}),
        ...(connected || omitted ? { theme: {
          ...(connected && { spokes: renamed(base.theme?.spokes) }),
          ...(omitted && { omittedSpokes: renamed(base.theme?.omittedSpokes) }),
        } } : {}),
      })
    },
    async undo() {
      if (saved !== undefined && base.raw !== null) await replaceProjectText(join(dir, '.noven.json'), saved, base.raw)
    },
  }
}
