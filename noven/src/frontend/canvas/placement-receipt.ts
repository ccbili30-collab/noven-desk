import type { HandoffResult } from '../../protocol/live-desk.ts'

export type Placement = { id: string; signal: AbortSignal; handoff: () => Promise<HandoffResult> }
export type LayoutWrite = (
  content: string,
  base: string | null,
  placement?: Placement
) => Promise<'ok' | 'conflict' | 'error'>

/**
 * [设计意图] 按下立即释放贴纸。保存回信若仍在路上，就向同一笔写入取结果。
 * 已确认时不等原回信。核对暂时失败时仍接受该笔写入自己的回信，不猜测、不补写。
 * 两路只结算一次，让后面的手动操作和撤销沿用同一份底稿。
 */
export async function writePlacement(
  { signal, handoff }: Placement,
  send: () => ReturnType<LayoutWrite>
) {
  signal.throwIfAborted()
  const takeover = Promise.withResolvers<HandoffResult>()
  let proof: Promise<HandoffResult> | undefined
  const verify = () => (proof ??= handoff().catch(() => 'unknown' as const))
  const check = () => takeover.resolve(verify())
  signal.addEventListener('abort', check, { once: true })
  try {
    const original = send().catch(() => 'error' as const)
    const status = await Promise.race([original, takeover.promise])
    if (status === 'ok' || (status === 'conflict' && !signal.aborted)) return status
    // A lost original response and a press may race. Both consult the same receipt once.
    const result = await verify()
    if (result === 'stopped' && signal.aborted) throw signal.reason
    if (result === 'unknown') return original
    return result === 'saved' ? 'ok' : 'error'
  } finally {
    signal.removeEventListener('abort', check)
  }
}
