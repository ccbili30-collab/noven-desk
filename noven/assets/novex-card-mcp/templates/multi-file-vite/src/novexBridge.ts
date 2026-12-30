// The same declarations are served to assistants through novex://docs/types.
import type { NovexStageApi } from '../novex-stage'
export type { NovexStageApi, NovexStageMessage, NovexStageSnapshot } from '../novex-stage'

export function getNovexStage(): NovexStageApi | null {
  return typeof window !== 'undefined' ? window.NovexStage ?? null : null
}

/** 安全写入：自动剥离嵌套 undefined，避免被宿主 stage_kv 拒收。 */
export async function saveStageJson(key: string, value: unknown): Promise<boolean> {
  const stage = getNovexStage()
  if (!stage?.storage) return false
  const sanitized = JSON.parse(JSON.stringify(value ?? null))
  return stage.storage.set(key, sanitized)
}

/** 严格读取：区分「键不存在（undefined）」和「读取报错（抛异常）」，避免报错被误判为空档。 */
export async function loadStageJsonStrict<T>(key: string): Promise<T | undefined> {
  const stage = getNovexStage()
  if (!stage?.storage) return undefined
  const val = await stage.storage.get(key)
  return val === undefined || val === null ? undefined : (val as T)
}
