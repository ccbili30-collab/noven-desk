/** Display data only. A session must be resolved again against the live local window on selection. */
export type StudioThread = {
  id:string
  directoryId:string
  title:string
  branch?:string|undefined
  draft?:boolean
  archived?:boolean
  closed?:boolean
  pinned?:boolean
  state:'working'|'blocked'|'waiting'|'done'|'idle'|'failed'|'stopped'|'unknown'
}
export type ThreadAction = 'pin'|'unpin'|'archive'|'restore'|'close'|'rename'
export type StudioThreads = {
  agentMode:boolean
  current:string|null
  rows:StudioThread[]
}
