/** One project file search for the tree and both positions of the room header. */
import { entryCaption } from '../ui/entry-locales.ts'
import { parentDir, type WorkspaceEntry } from 'noven-ledger/workspace-model'
import type { ShellT } from '../locales.ts'
import { forgetColdWhere, readColdSync, writeCold } from '../ui/cold-store.ts'

type FileResult = Pick<WorkspaceEntry, 'path' | 'title' | 'fileId' | 'dir' | 'hidden'>
interface Selection {
  readonly kind: 'file' | 'sticker' | 'cap' | 'url'
  readonly key: string
  readonly fileId?: string
}
interface Hit extends Selection { readonly title: string; readonly detail?: string; readonly placement?: Selection }
interface SearchArea {
  readonly root: string
  readonly session?: string | undefined
  readonly files: readonly FileResult[]
  readonly caps: readonly { id: string; label: string; fileId?: string }[]
  readonly stickers: readonly { id: string; title: string; path?: string; fileId?: string; isPortal?: boolean }[]
  readonly legacy?: unknown
}

function normalize(raw: string, root?: string) {
  const value = raw.trim().replace(/^["']|["']$/gu, '').replaceAll('\\', '/').toLowerCase()
  const base = root?.replaceAll('\\', '/').replace(/\/+$/u, '').toLowerCase()
  if (base && value === base) return ''
  if (base && value.startsWith(base + '/')) return value.slice(base.length + 1)
  return value.replace(/^\/+/u, '')
}

/**
 * @param raw User-entered name or path, optionally copied with quotes.
 * @param root Project directory; project prefixes are optional.
 * @param entries Exactly the entries visible in this project.
 * @param limit Maximum results for the current screen.
 * @returns The original entries, exact names and paths first. Empty input exits search.
 */
export function findWorkspaceFiles<T extends FileResult>(raw: string, root: string | undefined, entries: readonly T[], limit: number, includeFolders=false) {
  const needle = normalize(raw, root)
  if (!needle) return
  const matches = []
  for (const row of entries) {
    if ((!includeFolders && row.dir) || row.hidden) continue
    const path = row.path.toLowerCase()
    const title = row.title.toLowerCase()
    const inTitle = title.includes(needle) || entryCaption(row).toLowerCase().includes(needle)
    if (!inTitle && !path.includes(needle) && !needle.endsWith('/' + path)) continue
    const rank = path === needle || title === needle ? 0 : inTitle ? 1 : 2
    matches.push({ row, rank })
  }
  return matches.sort((a, b) => a.rank - b.rank || a.row.path.length - b.row.path.length)
    .slice(0, limit).map(item => item.row)
}

/** @returns The labels for search in either header position. */
export function searchLabels(t: ShellT) {
  return {
    hint: t('spatial.search.hint'), back: t('spatial.search.back'), recent: t('spatial.search.recent'),
    url: t('spatial.search.url'), files: t('spatial.search.files'), caps: t('spatial.search.desks'),
    stickers: t('spatial.search.stickers'), empty: t('spatial.search.empty'),
  }
}

const address = (root: string, session: string | undefined) => JSON.stringify([root, session ?? null])
const isUrl = (value: string) => /^(?:https?:\/\/|[a-z0-9-]+\.[a-z]{2,}(?:\/|$))/iu.test(value)
const fileHit = (row: FileResult): Hit => ({
  kind: 'file', key: row.path, title: entryCaption(row), ...(row.fileId && { fileId: row.fileId }), detail: parentDir(row.path),
})

function selections(root: string, session: string | undefined, legacy?: unknown): Selection[] {
  const rows = readColdSync<unknown>('search', address(root, session)) ?? legacy
  if (!Array.isArray(rows)) return []
  return rows.filter(row => row && ['url', 'file', 'cap', 'sticker'].includes(row.kind)
    && typeof row.key === 'string' && row.key && (row.fileId === undefined || typeof row.fileId === 'string')).slice(0, 12)
}

/**
 * [设计意图] 手作搜索记录按项目独立，明确进入对话后保留各自历史。不改作品或排版。
 * 旧项目的记录只读，旧文件名没有作品号时不替人猜测。每次打开按当前目录还原名称。
 * 一次只保存实际点过的入口，不保存输入框全文或卡面内容。项目移出时可整体清理。
 */
function remember(root: string, session: string | undefined, { kind, key, fileId }: Selection) {
  if (!root || !key) return
  const rest = selections(root, session).filter(entry => entry.kind !== kind ||
    (kind === 'file' ? entry.fileId !== fileId : entry.key !== key))
  writeCold('search', address(root, session), [{ kind, key, fileId }, ...rest].slice(0, 12))
}

/** Remove personal browsing records when a project leaves this computer's library. */
export function forgetWorkspaceSearch(root: string) {
  const prefix = '[' + JSON.stringify(root) + ','
  forgetColdWhere('search', key => key.startsWith(prefix))
}

function results(raw: string, area: SearchArea) {
  const { root, session, files, caps, stickers, legacy } = area
  const groups: { name: keyof ReturnType<typeof searchLabels>; rows: Hit[] }[] = []
  const q = raw.trim()
  const needle = normalize(q, root)
  const matches = (title: string, path = '') => title.toLowerCase().includes(needle) || path.toLowerCase().includes(needle)
  const desks: Hit[] = caps.map(row => ({ kind: 'cap', key: row.id, title: row.label, ...(row.fileId && { fileId: row.fileId }) }))
  const tiles: Hit[] = stickers.map(row => ({ kind: 'sticker', key: row.id, title: row.title, ...(row.fileId && { fileId: row.fileId }), ...(row.path && { detail: row.path }) }))
  const found = findWorkspaceFiles(q, root, files, 20) ?? []
  if (isUrl(q) && !found.some(row => row.title.toLowerCase() === needle)) {
    groups.push({ name: 'url', rows: [{ kind: 'url', title: q, key: q }] })
  }
  // A desk sticker and a file can be the same original. Keep named shortcuts,
  // same-named files and differently titled placements independently reachable.
  const originals=new Map<string,Hit>()
  const paths=new Map(files.map(row=>[row.path,row]))
  for(const tile of stickers){
    if(!tile.fileId||!tile.path||tile.isPortal)continue
    const original=paths.get(tile.path)
    if(!original||original.fileId!==tile.fileId||original.title!==tile.title||original.hidden)continue
    if(!originals.has(tile.path))originals.set(tile.path,{
      ...fileHit(original),placement:{kind:'sticker',key:tile.id,fileId:tile.fileId}
    })
  }
  const recent: Hit[] = []
  for (const row of selections(root, session, legacy)) {
    let hit: Hit | undefined
    if (row.kind === 'file' && row.fileId) {
      const original = files.find(item => item.fileId === row.fileId)
      if (original) hit = fileHit(original)
    } else if (row.kind === 'url' && isUrl(row.key)) {
      hit = { kind: 'url', key: row.key, title: row.key }
    } else if (row.kind === 'cap' || row.kind === 'sticker') {
      const entries = row.kind === 'cap' ? desks : tiles
      hit = entries.find(item => item.key === row.key && item.fileId === row.fileId)
    }
    if (hit && matches(hit.title, hit.key)) recent.push(hit)
  }
  groups.push({ name: 'recent', rows: recent.slice(0, 6) }, { name: 'caps', rows: desks.filter(row => matches(row.title)) })
  if (needle) {
    groups.push({ name: 'stickers', rows: tiles.filter(row => matches(row.title, row.detail)) })
    groups.push({ name: 'files', rows: found.map(fileHit) })
  }
  const unique=new Set<string>()
  for(const group of groups){
    group.rows=group.rows.flatMap(row=>{
      const candidate=row.kind==='file'?originals.get(row.key):undefined
      const twin=row.kind==='sticker'&&row.detail?originals.get(row.detail):undefined
      // A placement's own name or location may be the only match.
      const hit=candidate??(twin?.placement?.key===row.key&&twin.fileId===row.fileId?twin:row)
      if(group.name==='stickers'&&hit.kind==='file'){
        const filesGroup=groups.find(item=>item.name==='files')
        if(filesGroup){filesGroup.rows.push(hit);return []}
      }
      const identity=JSON.stringify([hit.kind,hit.key,hit.fileId])
      if(unique.has(identity))return []
      unique.add(identity)
      return [hit]
    })
  }
  return groups.filter(group => group.rows.length)
}

export const workspaceSearch = { results, remember }
