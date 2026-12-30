/**
 * noven-ledger — 应用侧账本的唯一地址簿。
 *
 * 项目内只用已有的 .noven/project.json 携带项目编号和展示提示，普通文件夹不补写。
 * 项目原件和房间留在真实目录。应用侧记录项目指针、目录身份及离线提示。
 * 挂载时只用工作区服务的显示名。解除挂载保留原身份，不能让同名目录接管。
 *
 * `NOVEN_HOME` 未设置时默认 `~/.noven`；设置后账本、注册表、绑定全部改到该根，
 * 用于 Web / Desktop 测试 / Desktop 正式三套数据完全隔离。默认/默认项目根由
 * `NOVEN_PROJECTS_ROOT` 显式指定；未指定时，设置了 `NOVEN_HOME` 就落在
 * `<NOVEN_HOME>/projects`，否则沿用 `~/诺文`。
 *
 * @module noven-ledger/registry
 */
import { createHash } from 'node:crypto'
import { checkedDirectory, insideDirectory, entryInfo, invalidEntry, occupiedEntry, projectDirectoryId, readProjectText, replaceProjectText, withStorageQueue } from './project-files.ts'
import { mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

import { DEFAULT_PROJECT_NAME, resolveAppHome, resolveMiscProjectRoot } from './app-paths.ts'

export { resolveAppHome, resolveMiscProjectRoot, resolveProjectsRoot } from './app-paths.ts'

const registryPath = () => join(resolveAppHome(), 'projects.json')
const MARKER = join('.noven', 'project.json')

// ---------- 纹身（项目内的最小标记） ----------

/** `.noven/project.json` 的落盘形态。title/description 是注册表的备份种子，不参与展示。 */
export interface ProjectMarker {
  readonly version: 2
  id: string
  title?: string
  description?: string
  createdAt?: string
}

function safeId(id: unknown): id is string {
  return typeof id === 'string' && !!id && !id.startsWith('.') && !/[/\\:\0]/u.test(id)
}

/**
 * Read a project-local data file without following linked intermediates or changing the project.
 * @param root Authorized directory of the selected project.
 * @param path File name relative to the project's historical settings directory.
 * @returns Original text, or null when the historical file is absent.
 */
export async function readLegacyText(root: string, path: string): Promise<string | null> {
  const parts = path.split('/')
  const name = parts.pop()
  if (!name || name === '.' || name === '..' || /[\\:\0]/u.test(name)) throw invalidEntry()
  try {
    const dir = await checkedDirectory(root, ['.noven', ...parts])
    return await readProjectText(join(dir, name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * Read a settings document without moving the older copy.
 * @param root Authorized directory of the selected project.
 * @param path Relative name within the project ledger.
 * @returns The app-side document if present, otherwise its untouched historical project copy.
 */
export async function readLedgerText(root: string, path: string): Promise<string | null> {
  if (path.split('/').some(part => !part || part === '.' || part === '..' || /[\\:\0]/u.test(part))) throw invalidEntry()
  const text = await readProjectText(join(await ledgerDir(root), path))
  return text ?? readLegacyText(root, path)
}

/**
 * Read a portable marker without writing a replacement.
 * @param root Authorized directory of the selected project.
 * @returns The supported project identity and display hints if available.
 */
export async function readMarker(root: string): Promise<ProjectMarker | undefined> {
  try {
    const text = await readLegacyText(root, 'project.json')
    if (text === null) return undefined
    const raw = JSON.parse(text) as Record<string, unknown>
    if (typeof raw !== 'object' || raw === null || !safeId(raw.id)) return undefined
    return {
      version: 2,
      id: raw.id,
      ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
      ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
      ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
    }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return undefined
  }
}

/**
 * Only explicit creation and project edits write a marker. Preserve unknown extension fields.
 * @param root Authorized directory of the selected project.
 * @param marker Project identifier and optional display hints.
 */
export async function writeMarker(root: string, marker: ProjectMarker): Promise<void> {
  if (!safeId(marker.id)) throw invalidEntry()
  await checkedDirectory(root, ['.noven'], true)
  const target = join(root, MARKER)
  const base = await readProjectText(target)
  const fields = base === null ? {} : JSON.parse(base)
  if (base !== null && fields?.id !== marker.id) throw invalidEntry('Invalid project marker')
  await replaceProjectText(target, base, JSON.stringify({ ...fields, ...marker }, null, 2) + '\n')
}

/**
 * 新项目编号。
 * @returns A new identifier independent of the project title and location.
 */
export function mintProjectId(): string {
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

// 保留旧标识，已有「杂项」仍归原目录。登记新默认目录时按目录身份分配独立标识。
export const MISC_PROJECT_ID = 'proj-misc'

/** 每次启动确保默认项目存在，保留已有内容和登记信息。 */
export async function ensureMiscProject(): Promise<RegisteredProject> {
  const misc = resolveMiscProjectRoot()
  const created = await mkdir(misc, { recursive: true })
  const projects = await registerProject(misc, { id: MISC_PROJECT_ID, title: DEFAULT_PROJECT_NAME, newDefault: created !== undefined })
  const row = projects.find(p => isMiscProjectRoot(p.root))
  if (row === undefined) throw new Error('misc project missing after register')
  return row
}

/** A fresh profile remains at the entrance until a project exists. Never cover a previous workspace. */
export async function awaitingFirstProject(): Promise<boolean> {
  const { projects, detached } = await loadFile()
  const row = projects[0]
  if (projects.length !== 1 || detached.length || !row?.newDefault || !isMiscProjectRoot(row.root)) return false
  return readdir(row.root).then(entries => entries.every(file => file === '.DS_Store'), () => false)
}

/**
 * 一个根是否就是默认项目（防被移出/改名）。
 * @param root Authorized directory of the selected project.
 * @returns Whether the path identifies the permanent fallback project.
 */
export function isMiscProjectRoot(root: string): boolean {
  const misc = resolveMiscProjectRoot()
  if (normalizeRoot(root) === normalizeRoot(misc)) return true
  try { return normalizeRoot(root) === realpathSync(misc) } catch { return false }
}

// ---------- 注册表（~/.noven/projects.json） ----------

/** Offline identity and last known display hints for one project. */
export interface RegisteredProject {
  readonly root: string
  /** Project id (marker twin); absent only on un-migrated v1 rows. */
  id?: string
  /** Identity of the actual folder. Absent on legacy rows. */
  readonly directoryId?: string
  title?: string
  readonly addedAt: string
  readonly newDefault?: boolean
  readonly legacySessions?: readonly string[]
  readonly archivedSessions?: readonly string[]
  readonly pinnedSessions?: readonly string[]
}

interface RegistryFile {
  readonly version: number
  readonly projects: readonly RegisteredProject[]
  readonly detached?: readonly RegisteredProject[]
  readonly independent?: boolean
  readonly awaitingHistory?: boolean
}

/** Serialize registry read-modify-write: two concurrent passes must not mint split identities. */
function withRegistryLock<T>(fn: (file: ProjectRecords) => Promise<T>, path = registryPath()): Promise<T> {
  return withStorageQueue(path, async () => fn(await loadFile(path)))
}

async function loadFile(path = registryPath()): Promise<{ path: string; raw: string | null; projects: RegisteredProject[]; detached: RegisteredProject[] }> {
  const text = await readProjectText(path)
  if (text === null) return { path, raw: null, projects: [], detached: [] }
  const parsed = JSON.parse(text) as RegistryFile
  const detached = parsed?.detached ?? []
  if (!Array.isArray(parsed?.projects) || !Array.isArray(detached) || [...parsed.projects, ...detached].some(p =>
    typeof p?.root !== 'string' || !isAbsolute(p.root) || (p.id !== undefined && !safeId(p.id)) ||
    (p.directoryId !== undefined && typeof p.directoryId !== 'string'))) throw invalidEntry('Invalid project registry')
  return {
    path, raw: text, projects: [...parsed.projects], detached: [...detached],
  }
}

async function saveFile({ path, raw: base }: ProjectRecords, projects: readonly RegisteredProject[], detached?: readonly RegisteredProject[], migration?: 'ready' | 'waiting'): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  const original = base === null ? {} : JSON.parse(base)
  if (migration === 'ready') delete original.awaitingHistory
  const file: RegistryFile = { ...original, version: 2, projects, ...(detached && { detached }),
    ...(migration === 'ready' && { independent: true }), ...(migration === 'waiting' && { awaitingHistory: true }) }
  const next = JSON.stringify(file, null, 2) + '\n'
  await replaceProjectText(path, base, next)
  return next
}

/**
 * Read the app registry. A damaged registry cannot be treated as permission to replace it.
 * @returns Registered project pointers in stored order.
 */
export async function loadRegistry(): Promise<readonly RegisteredProject[]> {
  return (await loadFile()).projects
}

/**
 * Normalize a user-supplied root: absolute, de-slashed, `.`/`..` folded.
 * @param root Authorized directory of the selected project.
 * @returns The path spelling used to compare registry entries.
 */
export function normalizeRoot(root: string): string {
  return resolve(root)
}

/**
 * Resolve project aliases before comparing registrations.
 * @param root Authorized directory of the selected project.
 * @returns The real directory of an existing project, or its saved location if offline.
 */
export async function projectRootPath(root: string): Promise<string> {
  if (!isAbsolute(root)) throw invalidEntry('Missing absolute project path')
  try { return await realpath(root) }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return normalizeRoot(root)
    throw error
  }
}

/**
 * The registry row for one root, when present.
 * @param root Authorized directory of the selected project.
 * @returns The matching registration, if any.
 */
export async function registryRow(root: string): Promise<RegisteredProject | undefined> {
  const canonical = await projectRootPath(root)
  const target = normalizeRoot(canonical)
  return (await loadFile()).projects.find(p => p.root === canonical || normalizeRoot(p.root) === target)
}

type ProjectRecords = Awaited<ReturnType<typeof loadFile>>

// 仅旧版未登记的账本按路径命名。已有账本就地使用，不搬家、不覆盖。
async function unregisteredId(file: ProjectRecords, path: string, directoryId: string): Promise<string> {
  const legacy = 'w-' + createHash('sha256').update(path).digest('hex').slice(0, 12)
  if (![...file.projects, ...file.detached].some(p => p.id === legacy) && await entryInfo(join(dirname(file.path), 'ledger', legacy))) return legacy
  return 'w-' + directoryId
}

function matchingProject(file: ProjectRecords, path: string, directoryId: string) {
  return file.projects.find(p => p.root === path && (!p.directoryId || p.directoryId === directoryId))
    ?? file.detached.find(p => p.directoryId === directoryId)
}

/** Only for history transfer. Detached records do not authorize access to the original directory. */
export async function previousProjects(): Promise<readonly RegisteredProject[]> {
  const file = await loadFile()
  return [...file.projects, ...file.detached].filter(item => item.legacySessions?.length)
}

export interface PreviousMount {
  readonly path: string
  readonly title: string
  readonly createdAt: string
  readonly directoryId?: string
  readonly sessionIds: readonly string[]
  readonly archived?: readonly string[]
  readonly pinned?: readonly string[]
  readonly detached?: boolean
}

/**
 * [设计意图] 项目只有一本登记簿。首次接管时按原侧栏顺序核对目录身份，把已移出和离线记录
 * 留在原簿中，不借历史对话恢复权限。一次原子替换同时记下接管完成，重启不再读取旧挂载状态。
 * @param readPrevious Read a previous window's ordered mounts, if the installation has any.
 */
export async function adoptProjects(readPrevious: () => Promise<readonly PreviousMount[] | undefined>): Promise<void> {
  await withRegistryLock(async file => {
    if (file.raw && JSON.parse(file.raw).independent === true) return
    const waiting = file.raw && JSON.parse(file.raw).awaitingHistory === true
    const old = await readPrevious().catch(async () => {
      // A legacy registry can still contain projects the author removed from their sidebar.
      // Preserve those identities offline until we can verify the previous order.
      if (!waiting) {
        const misc = file.projects.filter(p => isMiscProjectRoot(p.root))
        await saveFile(file, misc, [...file.detached, ...file.projects.filter(p => !misc.includes(p))], 'waiting')
      }
      throw new Error('旧项目清单暂时无法读取，已保留原件。')
    })
    if (!old) return saveFile(file, file.projects, file.detached, 'ready').then(() => undefined)
    const active: RegisteredProject[] = []
    const remaining = [...file.projects, ...file.detached]
    const detached: RegisteredProject[] = []
    for (const item of old) {
      const root = item.path
      const previous = remaining.find(p => p.root === root && (!item.directoryId || !p.directoryId || p.directoryId === item.directoryId))
        ?? (item.directoryId ? remaining.find(p => p.directoryId === item.directoryId) : undefined)
      if (previous) remaining.splice(remaining.indexOf(previous), 1)
      let directoryId = item.directoryId ?? previous?.directoryId
      // A new directory occupying the path of an unmounted project never inherits its history.
      if (!directoryId && !item.detached && await projectRootPath(root).catch(() => undefined) === root) {
        directoryId = await projectDirectoryId(root).catch(() => undefined) ?? undefined
      }
      const known = previous?.id ?? (directoryId ? await unregisteredId(file, root, directoryId) : undefined)
      const existing = [...active, ...detached].find(p => known && p.id === known)
      if (existing) {
        if (item.detached && directoryId === existing.directoryId) continue
        throw occupiedEntry()
      }
      if (!item.detached && active.some(p => p.root === root)) throw invalidEntry('Duplicate project mount')
      const rows = item.detached || !directoryId ? detached : active
      rows.push({
        ...previous, root, title: item.title, addedAt: previous?.addedAt ?? item.createdAt,
        ...(known && { id: known }), ...(directoryId && { directoryId }),
        ...(item.sessionIds.length && { legacySessions: item.sessionIds }),
        ...(item.archived?.length && { archivedSessions: item.archived }),
        ...(item.pinned?.length && { pinnedSessions: item.pinned }),
      })
    }
    for (const item of remaining) {
      if ((isMiscProjectRoot(item.root) || (waiting && file.projects.includes(item))) &&
        !active.some(p => p.root === item.root)) active.push(item)
      else detached.push(item)
    }
    await saveFile(file, active, detached, 'ready')
  })
}

/**
 * Register a project without altering its contents. A copied marker cannot displace another project.
 * @param root Existing directory.
 * @param opts A newly created project may request its own portable marker.
 * @returns The registry after adding or refreshing this entry.
 */
export async function registerProject(root: string, opts: { id?: string; title?: string; createMarker?: boolean; newDefault?: boolean; expectedDirectory?: string } = {}): Promise<readonly RegisteredProject[]> {
  const canonical = await projectRootPath(root)
  const directoryId = await projectDirectoryId(canonical)
  if (!directoryId) throw invalidEntry('Project directory missing')
  return withRegistryLock(async file => {
    if (opts.expectedDirectory !== undefined && (opts.expectedDirectory !== directoryId || root !== canonical)) throw occupiedEntry()
    if (directoryId !== await projectDirectoryId(canonical)) throw occupiedEntry()
    const marker = await readMarker(canonical)
    const here = file.projects.find(p => p.root === canonical)
    const existing = matchingProject(file, canonical, directoryId)
    const known = [...file.projects, ...file.detached]
    const portable = marker && marker.id !== MISC_PROJECT_ID && !known.some(p => p.id === marker.id) ? marker.id : undefined
    // 曾经的杂项被移走后保留原件的独立账本。新目录不能继承其对话、排版或文件授权。
    const preferred = opts.id === MISC_PROJECT_ID
      ? existing?.id ?? (known.some(p => p.id === MISC_PROJECT_ID) ? mintProjectId() : MISC_PROJECT_ID)
      : opts.id
    const id = preferred ?? existing?.id ?? portable ?? (opts.createMarker ? mintProjectId() : await unregisteredId(file, canonical, directoryId))
    if (!safeId(id) || known.some(p => p !== existing && p.id === id)) throw occupiedEntry()
    const title = existing?.title ?? opts.title ?? marker?.title ?? basename(canonical)
    const row = { ...existing, root: canonical, id, directoryId, title, addedAt: existing?.addedAt ?? new Date().toISOString(),
      ...(opts.newDefault && !known.length && { newDefault: true }) }
    const projects = here ? file.projects.map(p => p === here ? row : p) : [...file.projects, row]
    const detached = file.detached.filter(p => p !== existing)
    if (here && here !== existing) detached.push(here)
    if (opts.createMarker && !marker) await writeMarker(canonical, { version: 2, id, title, createdAt: row.addedAt })
    if (!here || here.id !== id || here.title !== title || here.directoryId !== directoryId) {
      await saveFile(file, projects, detached)
    }
    return projects
  })
}

/**
 * Remove a registration without abandoning the ledger or touching the original folder.
 *  The default project is permanent and rejects removal (设计理念 §15).
 * @param root Authorized directory of the selected project.
 * @param removedDirectoryId Identity verified before a project was sent to the operating system trash.
 * @returns Remaining registrations after removing this pointer.
 */
export async function unregisterProject(root: string, removedDirectoryId?: string): Promise<readonly RegisteredProject[]> {
  const canonical = await projectRootPath(root)
  const misc = await projectRootPath(resolveMiscProjectRoot())
  const normalizedCanonical = normalizeRoot(canonical)
  const normalizedRaw = normalizeRoot(root)
  if (normalizedCanonical === normalizeRoot(misc) || normalizedRaw === normalizeRoot(misc)) {
    throw new Error('misc project cannot be unregistered')
  }
  return withRegistryLock(async file => {
    const row = file.projects.find(p => {
      const saved = normalizeRoot(p.root)
      return p.root === canonical || saved === normalizedCanonical || saved === normalizedRaw
    })
    if (!row) return file.projects
    const next = file.projects.filter(p => p !== row)
    const directoryId = row.directoryId ?? removedDirectoryId ?? await projectDirectoryId(canonical).catch(() => null)
    const detached = directoryId ? [...file.detached, { ...row, directoryId }] : file.detached
    await saveFile(file, next, detached)
    return next
  })
}

/**
 * Keep a display hint for offline projects. Existing markers may store the title for transport.
 * @param root Authorized directory of the selected project.
 * @param title New display title to keep independently of the folder name.
 * @returns Updated registrations with the new display title.
 */
export async function renameProject(root: string, title: string): Promise<readonly RegisteredProject[]> {
  const canonical = await projectRootPath(root)
  if (canonical === await projectRootPath(resolveMiscProjectRoot())) throw new Error('misc project cannot be renamed')
  const row = await withRegistryLock(async file => {
    const found = file.projects.find(p => p.root === canonical)
    if (found === undefined) return undefined
    if (found.title !== title) await saveFile(file, file.projects.map(p => p === found ? { ...p, title } : p))
    return found
  })
  if (row === undefined) return loadRegistry()
  if (row.id !== undefined) {
    const marker = await readMarker(canonical)
    if (marker?.id === row.id && marker.title !== title) await writeMarker(canonical, {
      version: 2,
      id: row.id,
      title,
      ...(marker?.description !== undefined ? { description: marker.description } : {}),
      createdAt: marker?.createdAt ?? new Date().toISOString(),
    }).catch(() => { /* marker rewrite is best-effort; registry already holds the name */ })
  }
  return loadRegistry()
}

/**
 * Reserve both locations and publish only after the project and its sessions agree.
 * The registry owns identities, never the contents of the directory being transferred.
 * @param from Original registered location.
 * @param to Verified destination.
 * @param mode Whether the directory is already at the destination.
 * @param expectedId Identity chosen before entering the queue.
 * @param run Use the private ledger and publish registration around the final move.
 * @returns The result of the coordinated operation.
 */
export async function withRegistrationMove<T>(
  from: string, to: string, mode: 'move' | 'rebind', expectedId: string,
  run: (directory: string, publish: (finish: () => Promise<void>) => Promise<void>) => Promise<T>,
): Promise<T> {
  const path = registryPath()
  if (insideDirectory(from, to, true) || insideDirectory(from, dirname(path), true) || from === path || to === path) throw occupiedEntry()
  const [first, second] = [from, to].sort() as [string, string]
  return withStorageQueue(first, () => withStorageQueue(second, () => withRegistryLock(async file => {
    const row = file.projects.find(p => p.root === from)
    if (row?.directoryId && row.directoryId !== expectedId) throw occupiedEntry()
    if (file.projects.some(p => p !== row && (insideDirectory(from, p.root, true) || (p.root === to && row)))) throw occupiedEntry()
    if (mode === 'rebind') {
      const marker = await readMarker(to)
      if (marker && row?.id && marker.id !== row.id) throw invalidEntry('目标属于另一个项目。')
    }
    const owner = row?.id ?? await unregisteredId(file, from, expectedId)
    const directory = join(dirname(file.path), 'ledger', owner)
    return run(directory, async finish => {
      if (!row || file.raw === null) return finish()
      const directoryId = await projectDirectoryId(to)
      if (!directoryId) throw occupiedEntry()
      const next = file.projects.map(p => p === row ? { ...p, root: to, directoryId } : p)
      const written = await saveFile(file, next)
      try { await finish() } catch (error) {
        await replaceProjectText(file.path, written, file.raw)
        throw error
      }
    })
  }, path)))
}

/**
 * Whether the root exists on disk right now — a moved-away folder reports missing, not removal.
 * @param root Authorized directory of the selected project.
 * @returns Whether the selected path resolves to a directory.
 */
export async function dirExists(root: string): Promise<boolean> {
  try {
    return (await stat(root)).isDirectory()
  } catch {
    return false
  }
}

/**
 * The registered path owns its ledger. Two live folders with the same marker
 * must never edit each other's app-side data.
 * @param root Authorized directory of the selected project.
 * @returns The application directory for this project's settings and annotations.
 */
export async function ledgerDir(root: string): Promise<string> {
  const canonical = await projectRootPath(root)
  const file = await loadFile()
  const directoryId = await projectDirectoryId(canonical)
  if (!directoryId) throw invalidEntry('Project directory missing')
  const row = matchingProject(file, canonical, directoryId)
  return join(dirname(file.path), 'ledger', row?.id ?? await unregisteredId(file, canonical, directoryId))
}

/**
 * Per-session binding files — keyed by session, surviving folder moves.
 * @returns Application directory containing session binding records.
 */
export function bindingsDir(): string {
  return join(resolveAppHome(), 'bindings')
}
