import { join, isAbsolute, resolve } from 'node:path'
import { readProjectText, resolveAppHome } from 'noven-ledger'
import { adoptProjects, type PreviousMount } from '../ledger/registry.ts'

export function previousHome(): string | undefined {
  const data = process.env.NOVEN_DATA_ROOT?.trim()
  if (!data || resolveAppHome() !== resolve(data, 'library')) return
  return resolve(data, 'harness')
}

/** Import the former mount list once, regardless of which assistants are installed. */
export async function restoreProjects(): Promise<void> {
  await adoptProjects(async () => {
    const home = previousHome()
    if (!home) return
    const raw = await readProjectText(join(home, 'storages', 'workspace.json'))
    if (raw === null) return
    const old = JSON.parse(raw)
    if (old?.global?.initialized === false) return
    const order: unknown = old?.global?.workspaceIds
    if (!Array.isArray(order) || !old.tables?.workspaces) throw new Error('旧项目清单格式不完整，已保留原件')
    const archived = new Set<string>(old.global.archivedSessionIds ?? [])
    const pinned: string[] = old.global.pinnedSessionIds ?? []
    const mounts = order.map(id => ({ item: old.tables.workspaces[id], detached: false }))
    for (const prior of old.global.unmounted ?? []) mounts.push({ item: prior.record, detached: true })
    return mounts.map(({ item, detached }): PreviousMount => {
      if (!item || typeof item.path !== 'string' || !isAbsolute(item.path) || typeof item.title !== 'string'
        || typeof item.createdAt !== 'string' || !Array.isArray(item.sessionIds)
        || item.sessionIds.some((sid: unknown) => typeof sid !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(sid))) {
        throw new Error('旧项目记录无效，已保留原件')
      }
      const sessionIds: string[] = item.sessionIds.filter((sid: string) => sid !== old.global.pendingSessionDeletion
        && (!item.sessionOwners?.[sid] || item.sessionOwners[sid].includes('')))
      return { path: item.path, title: item.title, createdAt: item.createdAt, sessionIds, detached,
        archived: sessionIds.filter(id => archived.has(id)), pinned: pinned.filter(id => sessionIds.includes(id) && !archived.has(id)),
        ...(typeof item.directoryId === 'string' && { directoryId: item.directoryId }) }
    })
  })
}
