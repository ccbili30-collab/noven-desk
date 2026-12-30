/** One pending import per project in this window. No file bytes enter a persisted store. */
import type { FolderTarget } from 'noven-ledger/workspace-model'
import type { ObservableSnapshot } from 'noven-store'
import { IMPORT_FILE_LIMIT, type ImportLanded, type ImportReport } from 'noven-ledger/project-import'
import { readBase64 } from '../read-file.ts'
import { projectAddress } from '../project-address.ts'

interface Target { readonly folder?: FolderTarget; readonly root: string }
export interface ImportPack extends Target {
  readonly id: number
  readonly name: string
  readonly report?: ImportReport
  readonly busy?: boolean
  readonly error?: 'size' | 'conflict' | 'write' | 'format' | 'unknown' | undefined
}

interface Destination { target: string; targetId?: string; asFile: boolean }
interface Slot { pack: ImportPack; encoded?: string }

async function send(slot: Slot, destination?: Destination) {
  const { pack, encoded } = slot
  const body = { op: destination ? 'commit' : 'analyze', name: pack.name, file: encoded, ...destination }
  return fetch('api/noven-import?' + projectAddress(pack), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}

function failure(status: number): NonNullable<ImportPack['error']> {
  if (status === 413) return 'size'
  if (status === 409 || status === 403 || status === 404) return 'conflict'
  return status === 400 ? 'format' : 'write'
}

/**
 * [设计意图] 文件选择时固定项目和目标目录。分析、取消、确认共用同一份输入，
 * 换项目不会挪走落点，旧请求也不能清掉新选择。丢失回执不自动重试，避免多出一份作品。
 * @returns Actions and a read-only snapshot scoped to each project.
 */
export function createImports(landed: (owner: Target, items: readonly ImportLanded[]) => void) {
  let sequence = 0
  const projects = new Map<string, Slot>()
  const listeners = new Set<() => void>()
  const update = (slot: Slot, patch?: Partial<ImportPack>) => {
    if (projects.get(slot.pack.root) !== slot) return
    if (patch) slot.pack = { ...slot.pack, ...patch }
    else projects.delete(slot.pack.root)
    for (const fn of listeners) fn()
  }
  const snapshot = (id: string): ObservableSnapshot<ImportPack | undefined> => ({
    getSnapshot: () => projects.get(id)?.pack,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
  })
  const begin = async (file: File, target: Target) => {
    if (projects.get(target.root)?.pack.busy) return
    const slot: Slot = { pack: { ...target, id: ++sequence, name: file.name } }
    projects.set(target.root, slot)
    update(slot, {})
    if (file.size > IMPORT_FILE_LIMIT) return update(slot, { error: 'size' })
    try {
      slot.encoded = await readBase64(file)
      if (projects.get(target.root) !== slot) return
      const response = await send(slot)
      if (!response.ok) return update(slot, { error: failure(response.status) })
      const report: ImportReport = await response.json()
      update(slot, { report })
    } catch { update(slot, { error: 'format' }) }
  }
  const commit = async (pack: ImportPack, destination: Destination) => {
    const active = projects.get(pack.root)
    if (!active || active.pack !== pack || pack.busy || !pack.report || pack.error === 'unknown') return
    update(active, { busy: true, error: undefined })
    let items: ImportLanded[]
    try {
      const response = await send(active, destination)
      if (!response.ok) return update(active, { busy: false, error: failure(response.status) })
      const result = await response.json()
      if (!result.ok || !Array.isArray(result.landed)) throw new Error('missing receipt')
      items = result.landed
    } catch { return update(active, { busy: false, error: 'unknown' }) }
    update(active)
    landed(pack, items)
  }
  const cancel = (pack: ImportPack) => {
    const active = projects.get(pack.root)
    if (active?.pack.id === pack.id && !active.pack.busy) update(active)
  }
  return { snapshot, begin, commit, cancel }
}

export type Imports = ReturnType<typeof createImports>
