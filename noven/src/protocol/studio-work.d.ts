export type StudioFile = { fileId:string; mtime:number; revision:string }
export type StudioAddress = {
  root:string
  directoryId:string
  ref?: {path:string; folder:boolean; fileId:string; revision?:string; witnessedAt?:number}
  /** A file mentioned with the editor's picker, before it has a work identity. */
  pick?:{path:string; witnessedAt:number}
  locate?:true
  changes?: {id:string; path:string; witnessedAt:number}[]
}
export type StudioPoint = Pick<StudioAddress,'root'|'directoryId'> & {
  ref: {path:string; fileId:string; folder:false; revision:string}
  text:string
}
export type StudioInspection = {
  kind:'git'|'folder'
  originals: {id:string; path:string; file:StudioFile}[]
  recovery?: {kind:'moved'; path:string}|{kind:'trash'|'edited'|'replaced'|'unknown'|'denied'|'missing'}
  pin?: { path:string; stamp:string }
}
/** Project-local view of the active native session. No transcript or executing instruction crosses this boundary. */
export type FileChange = {
  id: string
  /** Unversioned journal item used to match the status strip with this exact write. */
  itemId?: string
  path: string
  at: number
  /** Most recent preceding write to this path. Zero when its time is not known. */
  priorAt?: number
  original?: StudioFile
  added: number
  removed: number
  clipped: boolean
  lines: {kind: 'add' | 'del' | 'context' | 'gap'; text: string; line?: number}[]
  changeKind: 'added' | 'deleted' | 'edited' | 'renamed'
}
export type ProposedChange = Pick<FileChange, 'path' | 'lines' | 'clipped'>
/** Bounded, local action notices. Never contain a command, search term, tool payload or credentials. */
export type WorkEvent = {
  id:string
  action:'read'|'write'|'tool'|'looking'|'placing'|'list'|'search'|'execute'|'preview'|'build'|'test'|
    'capture'|'copyCapture'|'startRecording'|'finishRecording'|'compare'|'review'|'delegate'|'wait'|'question'|'stop'|'download'|'create'|'move'|'rename'|
    'delete'|'restore'|'copy'|'branch'|'commit'|'browse'|'web'|'history'|'picture'|'illustrate'|'verify'|'output'|'undo'|'redo'|'apply'
  outcome:'running'|'completed'|'failed'|'stopped'|'unknown'
  /** A literal search ended with the documented no-match exit code. */
  noMatches?:true
  /** Set only for an explicit copy request with a recorded result. */
  copied?:boolean|undefined
  at:number
}
export type WorkStep = {
  /** Absent for the conversation owner, even when several tools run in parallel. */
  agent?: string
  id:string
  paths:string[]
  action:'read'|'write'|'tool'
  /** Set when inspecting an image original so the canvas can apply scan styling. */
  media?:'image'
  desk?:'looking'|'placing'
  failed:boolean
  at?:number
  originals?:StudioInspection['originals']
  proposals?:ProposedChange[]
}
// Keep the shared contract declaration-only. The desktop CLI also compiles this graph.
export type DeskCause =
  | 'deskChanged' | 'deskScope' | 'deskSelection' | 'deskIncomplete' | 'deskLargeTheme'
  | 'deskSticker' | 'deskLocked' | 'deskCard' | 'deskPlan'
  | 'deskPending' | 'deskWrite' | 'deskStop' | 'deskTrial' | 'deskPrevious'
export type WorkCause = DeskCause | 'permission'|'missing'|'exists'|'space'|'readOnly'|'inUse'|'directory'|'login'|'service'|'limit'|'context'|'timeout'|'setup'|'batch'|'unconfirmed'
export type WorkProblem = { item:string; cause:WorkCause; code?:string }
export type Work = {
  problem?: WorkProblem
  turn: string
  message?: string
  reply: string
  /** Latest visible assistant text, never reasoning or tool output. Only the conversation keeps the complete history. */
  speech?: { id: string; text: string; at: number; writing: boolean; clipped: boolean }
  aside?: {id:string; at:number; text:string}
  /** Current provider status only. A gap between file operations conveys no status. */
  phase?: 'thinking' | 'reviewing' | 'answering' | 'delayed' | 'preparingEdit' | 'connecting' | 'planning' | 'command' | 'using' | 'coordinating' | 'searching' | 'inspecting' | 'drawing'
  /** Only current host task identities can extend command presentation beyond the reply. */
  background?: { count: number; ids: string[]; current: boolean }
  working: boolean
  stopping?:boolean
  waiting: boolean
  canStop: boolean
  finished?: 'success'|'unknown'
  end: 'failed' | 'stopped' | 'unknown' | null
  step:WorkStep|null
  events?:WorkEvent[]
  /** Count only. The native viewer keeps all operation text in the owning conversation. */
  watchCount?:number
  /** The last completed child read remains a location until its next operation or return. */
  agents?: {id:string;name:string;last?:string;read?:WorkStep}[]
  parallel?:WorkStep[]
  read?:WorkStep
  /** Earlier writes in this turn share the same excerpt limit. Only edits carry current file receipts. */
  earlierEdits?: FileChange[]
  edits: FileChange[]
}
export type StudioActivity = {
  kind: 'activity'
  root: string
  session: string
  work: Work
}

/** A local, single-use choice. No writable layout or filesystem pointer crosses the studio port. */
export type StudioTrial = {
  id: string
  title: string
  caption: string
  page?: string
  phase: 'preview' | 'saving' | 'stale' | 'failed'
}
