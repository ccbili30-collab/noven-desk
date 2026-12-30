/** One observable file listing per focused project, refreshed on change or focus. */
import type { ObservableSnapshot } from 'noven-store'
import type { ShellT } from './locales.ts'
import { projectAddress, type ProjectAddr } from './project-address.ts'

import type { WorkspaceSnapshot, FolderThemeMeta, InitialTheme } from 'noven-ledger/workspace-model'
export type { WorkspaceSnapshot } from 'noven-ledger/workspace-model'

/**
 * Cold-layer bridge: the in-session cache forgets everything on reload, so a
 * page reload would wait for a fresh round-trip before showing the drawer.
 * These hooks are assigned by the shell (workspace-cache.ts reads/writes
 * localStorage); the source stays storage-agnostic for tests.
 */
let coldRead: ((scope: string) => WorkspaceSnapshot | undefined) | undefined
let coldWrite: ((scope: string, tree: WorkspaceSnapshot) => void) | undefined

/** Wire the persistent tree cache in (called once from the shell). */
export function bindWorkspaceCache(hooks: {
  readonly read?: (scope: string) => WorkspaceSnapshot | undefined
  readonly write?: (scope: string, tree: WorkspaceSnapshot) => void
}): void {
  coldRead = hooks.read
  coldWrite = hooks.write
}

const api = (addr: ProjectAddr): string => 'api/noven-workspace/files?' + projectAddress(addr)

type Listing = WorkspaceSnapshot & { readonly layout?: string | null }
/** Only the desk that received these exact rows can consume the associated layout.
 * Neither a cold tree nor a persisted search index carries the document. */
export type ListedLayout = { readonly started: number; readonly content: string | null }
const layouts = new WeakMap<WorkspaceSnapshot, ListedLayout>()
const unverified = new WeakSet<WorkspaceSnapshot>()

/** @returns 'cached' until the host verifies the project's current originals. */
export function listedLayout(snapshot: WorkspaceSnapshot) {
  return unverified.has(snapshot) ? 'cached' : layouts.get(snapshot)
}

/**
 * 拉一次树；`since` 与远端 token 相同返回 'unchanged'，路由缺失或请求
 * 失败返回 undefined（订阅者保留上一份快照）。
 * @param addr - 会话或裸项目根。
 * @param since - 上一轮拿到的 revision token。
 * @param near 只请求根目录和通往目标的一条路径，不作为完整目录使用。
 * @param layout 同一次读取核实画布排版，仅用于前台项目。
 * @returns 新树、'unchanged' 或 undefined。
 */
export async function fetchWorkspaceSnapshot(addr: ProjectAddr, since?: string, near?:string, layout = false): Promise<Listing | 'unchanged' | undefined> {
  const url = api(addr) + (near === undefined ? '' : '&near=' + encodeURIComponent(near)) + (since === undefined ? '' : '&since=' + encodeURIComponent(since)) + (layout ? '&layout=1' : '')
  const response = await fetch(url).catch(() => undefined)
  if (response === undefined) return undefined
  if (response.status === 304) return 'unchanged'
  if (!response.ok) return undefined
  const result: Listing | undefined = await response.json().catch(() => undefined)
  return result && Array.isArray(result.entries) && typeof result.revision === 'string' ? result : undefined
}

/**
 * 切换项目时先展示该项目最近的快照。订阅、重新聚焦和宿主通知都可能发起刷新。
 * 同一目录最多有一份完整读取在途，变化合并为下一次读取。局部结果不参与全树校验。
 * @param addr - 当前要看的项目地址（请求用）；`scope` 是它的留存键（项目根优先）；undefined 表示还没有项目。
 * @returns 可订阅快照 + 手动刷新。
 */
export function workspaceSource(addr: () => (ProjectAddr & { readonly scope?: string }) | undefined): ObservableSnapshot<WorkspaceSnapshot | undefined> & { readonly refresh: () => void; readonly locate: (root:string,path:string,signal:AbortSignal)=>Promise<'found'|'missing'|'hidden'|'denied'|'failed'|undefined>; readonly forget:(scope:string)=>void; readonly peek:(scope:string)=>WorkspaceSnapshot|undefined; readonly readFolder:(root:string,path:string,signal:AbortSignal)=>Promise<void> } {
  let snapshot: WorkspaceSnapshot | undefined
  let lastKey: string | undefined
  let generation = 0
  let active = false
  /** 每个项目最近一份树；since token 只在同项目内带，不同项目同树撞哈希不会假 304。 */
  const byScope = new Map<string, WorkspaceSnapshot>()
  const listeners = new Set<() => void>()
  const publish = (next: WorkspaceSnapshot | undefined): void => {
    if (next === snapshot) return
    snapshot = next
    for (const listener of listeners) listener()
  }
  type Scan = {key:string; again:boolean; changed:boolean}
  let current: Scan | undefined
  const remember = (key:string, next:WorkspaceSnapshot) => {
    byScope.delete(key)
    byScope.set(key,next)
    let count=0
    for(const [other,tree] of [...byScope].reverse()){
      if(other!==key && (count+tree.entries.length>250000 || byScope.size>24)) byScope.delete(other)
      else count+=tree.entries.length
    }
    if (!next.issues?.length) coldWrite?.(key, next)
  }
  const poll = async (refresh=false): Promise<void> => {
    const target = addr()
    const key = target === undefined ? undefined : target.scope ?? api(target)
    let opening = key !== lastKey
    if (opening) {
      ++generation
      current=undefined
      lastKey = key
      const cold = key === undefined ? undefined : byScope.get(key) ?? coldRead?.(key)
      const preview: WorkspaceSnapshot | undefined = key === undefined || cold === undefined ? undefined : { ...cold, scope: key, preview: true }
      if (preview) unverified.add(preview)
      publish(preview)
    }
    if (target === undefined || key === undefined) return
    if(current?.key===key) {
      if(refresh)current.again=true
      return
    }
    const scan: Scan={key,again:false,changed:false}
    current=scan
    try{
      do{
        scan.again=false
        scan.changed=false
        const fast = opening || !snapshot
        opening = false
        const started = performance.now()
        const next=await fetchWorkspaceSnapshot(target,fast?undefined:byScope.get(key)?.revision,fast?'':undefined,true)
        if (current !== scan) return
        if(scan.changed)continue
        if (next === undefined) {
          if (!snapshot?.failed) publish({
            ...(snapshot ?? { scope: key, revision: '', entries: [] }), preview: true, failed: true,
          })
        } else if (next === 'unchanged') {
          const complete = byScope.get(key)
          if (snapshot?.preview && complete) {
            const layout = layouts.get(complete)
            if (layout) layouts.set(complete, { ...layout, started })
            publish(complete)
          }
        } else {
          const { layout, ...listing } = next
          const scoped = { ...listing, scope: key }
          if (typeof layout === 'string' || layout === null) layouts.set(scoped, { started, content: layout })
          if(!scoped.preview)remember(key,scoped)
          publish(scoped)
          if(fast && scoped.preview)scan.again=true
        }
      }while(scan.again && current===scan)
    }finally{
      if(current===scan)current=undefined
    }
  }
  // A click can beat a directory watcher. Ask for the actual path, including its
  // parents, without treating a missing row in an incomplete list as deletion.
  const locate = async (root:string,path:string,signal:AbortSignal) => {
    const turn=generation
    const target=addr()
    if(signal.aborted||root!==lastKey||target?.root!==root)return
    const result=await fetchWorkspaceSnapshot(target,undefined,path)
    if(signal.aborted||turn!==generation||addr()?.root!==root)return
    if(!result||result==='unchanged'||result.scope!==root)return 'failed' as const
    const includes=(part:string)=>part===path||path.startsWith(part+'/')
    if(result.issues?.some(issue=>(!issue.path||includes(issue.path))&&issue.reason==='permission'))return 'denied' as const
    if(result.entries.some(row=>row.hidden&&includes(row.path)))return 'hidden' as const
    if(!result.entries.some(row=>row.path===path&&row.fileId))return 'missing' as const
    const old=snapshot
    const previous = old?.scope === root ? old.entries : []
    const parents = result.entries.filter(row=>includes(row.path))
    const replaced = parents.filter(row=>{
      const before = previous.find(entry=>entry.path===row.path)
      return !before || before.fileId!==row.fileId || before.dir!==row.dir || before.hidden
    })
    if (!old?.failed && !replaced.length && parents.every(row=>
      previous.find(before=>before.path===row.path)?.changedAt===row.changedAt)) return 'found' as const
    // Keep unrelated entries intact until the next complete response. Never
    // copy that merged view into the durable cache or issue a revision for it.
    const fresh=new Map(result.entries.map(row=>[row.path,row]))
    const entries=previous.filter(row=>!fresh.has(row.path) &&
      !replaced.some(parent=>row.path.startsWith(parent.path+'/')))
    publish({scope:root,revision:'',entries:entries.concat([...fresh.values()]),preview:true})
    if(current)current.changed=true
    void poll(true)
    return 'found' as const
  }
  // Opening a visible folder need not wait for unrelated subtrees. Only fill an
  // unlisted level. A newer listing (even of the same name) always wins.
  const readFolder = async (root: string, path: string, signal: AbortSignal) => {
    const base = snapshot
    const target = addr()
    if (!base?.preview || base.failed || base.scope !== root || target?.root !== root || signal.aborted) return
    const folder = base.entries.find(row => row.path === path)
    const parent = path + '/'
    if (!folder?.dir || !folder.fileId || folder.hidden || base.entries.some(row => row.path.startsWith(parent))) return
    const result = await fetchWorkspaceSnapshot(target, undefined, path)
    if (!result || result === 'unchanged' || signal.aborted || snapshot !== base ||
        result.scope !== root || addr()?.root !== root) return
    const same = result.entries.find(row => row.path === path)
    if (!same?.dir || same.fileId !== folder.fileId || result.entries.some(row =>
        row.hidden && (path === row.path || path.startsWith(row.path + '/')))) return
    const children = result.entries.filter(row => row.path.startsWith(parent))
    if (children.length) publish({ ...base, revision: '', entries: base.entries.concat(children) })
  }
  const onFocusOrVisible = (): void => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') void poll()
  }
  return {
    getSnapshot: () => snapshot,
    peek: scope=>byScope.get(scope),
    subscribe: (listener) => {
      listeners.add(listener)
      if (!active) {
        active = true
        void poll()
        if (typeof window !== 'undefined') window.addEventListener('focus', onFocusOrVisible)
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onFocusOrVisible)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && active) {
          active = false
          if (typeof window !== 'undefined') window.removeEventListener('focus', onFocusOrVisible)
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onFocusOrVisible)
        }
      }
    },
    locate,
    readFolder,
    forget: (scope: string) => byScope.delete(scope),
    refresh: () => { void poll(true) },
  }
}

/** A refused workspace change carries the route status, including offline (0). */
export class WorkspaceActionError extends Error {
  constructor(readonly status: number, detail: string) { super(detail || String(status)) }
}

/** @returns A reason the user can act on, shared by all workspace surfaces. */
export function workspaceIssue(t: ShellT, error: unknown): string {
  if (!(error instanceof WorkspaceActionError)) return error instanceof Error ? error.message : String(error)
  if (error.message === 'containsProjects') return t('spatial.tree.containsProjects')
  if (error.message === 'restoreParent') return t('spatial.trash.parent')
  if (error.message === 'restoreLocationChanged') return t('spatial.trash.moved')
  if (error.message === 'copyLink') return t('spatial.tree.copyLink')
  if (error.message === 'selectionChanged') return t('spatial.tree.reselect')
  return t(error.status === 409 ? 'spatial.tree.occupied' : 'spatial.tree.failed')
}

type FolderOperation =
  | ((
    | { readonly op: 'create_document'; readonly path: string; readonly kind: 'note' | 'page' | 'blank' | 'text'; readonly content?: string }
    | { readonly op: 'create_dir' | 'create_spoke'; readonly path: string }
    | { readonly op: 'create_theme'; readonly path: string; readonly title: string; readonly spokes?: readonly string[]; readonly exclusive?: boolean; readonly initial?: InitialTheme; readonly avatar?: string; readonly sky?: string }
  ) & { readonly parentId: string | undefined })
  | ((
    | { readonly op: 'present'; readonly path: string; readonly view: 'hidden' | 'file' | 'tree' }
    | { readonly op: 'duplicate'; readonly path: string; readonly toDir?: string | undefined }
    | { readonly op: 'rename'; readonly path: string; readonly name: string }
    | { readonly op: 'reorder_spoke'; readonly path: string; readonly before: string | null }
    | { readonly op: 'set_spoke'; readonly path: string; readonly connected: boolean }
    | { readonly op: 'promote_to_folder'; readonly path: string; readonly targetParent?: string }
    | { readonly op: 'demote_folder'; readonly path: string; readonly col?: number | undefined; readonly row?: number | undefined; readonly toDir?: string | undefined }
    | { readonly op: 'move_into_folder'; readonly from: string; readonly toDir: string; readonly offerUndo?: boolean; readonly undoMove?: string | undefined }
    | { readonly op: 'promote_theme'; readonly path: string; readonly title?: string; readonly sky?: string; readonly avatar?: string }
    | { readonly op: 'demote_theme'; readonly path: string }
    | { readonly op: 'rename_theme'; readonly path: string; readonly title: string }
  ) & { readonly fileId: string | undefined; readonly toDirId?: string | undefined })

/**
 * [设计意图] 在文件夹里新建要认准父目录，改已有内容要认准作品。
 * 不让旧预览、未完成的目录读取或缺失的目标目录身份退回到仅凭路径修改。
 * @param addr Exact workspace.
 * @param op Operation from the tree, a sticker or a drawer.
 * @returns The path confirmed on disk.
 * @throws WorkspaceActionError for a refused request, an offline server or a missing receipt.
 */
export async function folderOp(addr: ProjectAddr, op: FolderOperation): Promise<{
  readonly path?: string; readonly folderPath?: string; readonly filePath?: string; readonly unwrapped?: boolean; readonly undoMove?: string; readonly theme?: FolderThemeMeta
}> {
  if ('fileId' in op) {
    const destination = 'toDir' in op ? op.toDir : 'targetParent' in op ? op.targetParent : undefined
    if (!op.fileId || (destination && !op.toDirId)) throw new WorkspaceActionError(409, 'selectionChanged')
  } else if (op.path.includes('/') && !op.parentId) {
    throw new WorkspaceActionError(409, 'selectionChanged')
  }
  const url = api(addr.root ? { root: addr.root } : addr)
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(op) })
    .catch((reason: unknown) => { throw new WorkspaceActionError(0, String(reason)) })
  const body = await response.text()
  let receipt
  try { receipt = JSON.parse(body) } catch {
    throw new WorkspaceActionError(response.status, body.slice(0, 160))
  }
  if (!response.ok || receipt?.ok !== true) throw new WorkspaceActionError(response.status, typeof receipt?.error === 'string' ? receipt.error : '')
  return receipt
}
