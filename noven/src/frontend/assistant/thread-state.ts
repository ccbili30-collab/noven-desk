import type { StudioThread } from '../../protocol/studio-threads.d.ts'
import { words } from './words.ts'

type Status = Pick<StudioThread, 'state'>

export const waiting=(row:Status)=>row.state==='blocked' || row.state==='waiting'
export const rank=(row:Status)=>waiting(row)?0:row.state==='working'?1:2

export const progress = {
  draft:words.draftTag,
  waiting:words.workWaiting,blocked:words.workWaiting,
  failed:words.workFailed,stopped:words.workStopped,unknown:words.workUncertain,
  working:words.workRunning,done:words.workDone,idle:words.workIdle
}

export function importantThread<T extends Status>(rows: readonly T[]) {
  return rows.find(waiting) ?? rows.find(row=>row.state==='working')
}
