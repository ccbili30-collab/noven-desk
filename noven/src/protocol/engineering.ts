/** Local window only. A caller selects a listed checkout by identity, never supplies a command cwd. */
export interface Recipe {
  id: 'preview' | 'build' | 'test' | 'run' | 'install' | 'check'
  command: string
  key: string
  path: string
  stamp: string
  fileId: string
  label?: string
  detail?: string
}
export interface ProjectCommands { tree: string; items: Recipe[] }
export interface Checkout {
  recipes?: Recipe[]
  buildRoot?: string
  serving?: boolean
  id: string
  kind: 'project' | 'managed' | 'external'
  path: string
  branch: string
  head: string
  base?: string
  sourceBranch?: string | undefined
  locked: boolean
  missing: boolean
}
export interface EngineeringCatalog {
  repository: string | null
  trees: Checkout[]
}
export type EngineeringAction =
  | { op: 'catalog' | 'activity' }
  | { op: 'events'; after?: number; sessionId?: string }
  | { op: 'checks'; tree: string }
  | { op: 'point'; location: string }
  | { op: 'selection'; id: string; location: string }
  | { op: 'commands'; tree?: string; paths?: string[] }
  | { op: 'launch'; tree: string; path: string; key: string; stamp: string; requestId: string; timeoutMs?: number }
  | { op: 'changes'; tree: string }
  | { op: 'review'; tree: string; paths?: string[] }
  | { op: 'apply'; tree: string; paths?: string[]; token: string }
  | { op: 'transfers' }
  | { op: 'reviewRollback'; id: string; paths?: string[] }
  | { op: 'rollback'; id: string; paths?: string[]; token: string }
  | { op: 'patch'; tree: string; path: string }
  | { op: 'discard' | 'undo' | 'adopt' | 'retract'; tree: string; path: string; token: string }
  | { op: 'remove'; tree: string; head: string }
  | { op: 'add'; branch: string; base: string }

export type TerminalState = 'starting' | 'running' | 'stopping' | 'succeeded' | 'failed' | 'stopped' | 'timeout' | 'unknown'
export interface SourcePoint {
  fileId: string
  revision: string
  location: string
  path: string
  line: number
  column: number
  tag: string
  component?: string
  related: string[]
}
export interface TerminalRun {
  point?: SourcePoint
  id: string
  tree: string
  cwd: string
  branch: string
  head: string
  command: string | null
  state: TerminalState
  pid?: number
  previewPort?: number
  issue?: 'unverified' | 'launch' | 'background'
  recipe?: Recipe['id']
  entry?: Pick<Recipe, 'id' | 'label' | 'key' | 'path' | 'fileId' | 'stamp'>
  startedAt: number
  endedAt?: number
  exitCode?: number
  signal?: number
  timeoutMs: number
}
export type UnavailableTask = Pick<TerminalRun, 'id' | 'state' | 'pid'> & { root: string }
/** Metadata for buttons on the project desk. No shell transcript or command. */
export type EntryRun = Pick<TerminalRun, 'id' | 'tree' | 'state' | 'exitCode' | 'previewPort' | 'endedAt'> & {
  entry: NonNullable<TerminalRun['entry']>
  startedAt: number
  via?: string
}
/** Local, short-lived observations. Never include source text, search terms, prompts or command output. */
export type EngineeringOperation = 'inspect' | 'copy' | 'list' | 'search' | 'read' | 'save' | 'create' | 'replace' |
  'rename' | 'delete' | 'commands' | 'launch' | 'stop' | 'changes' | 'review' | 'apply' | 'rollback' | 'reviewRollback'
export interface EngineeringEvent {
  seq: number
  id: string
  at: number
  actor: 'assistant' | 'author'
  action: EngineeringOperation
  state: 'working' | 'waiting' | 'started' | 'succeeded' | 'failed' | 'denied' | 'stopped' | 'timeout' | 'unknown'
  tree?: string
  path?: string
  to?: string
  run?: string
  line?: number
  exitCode?: number
}
export interface EngineeringCheck {
  id: string
  kind: Recipe['id']
  path: string
  key: string
  startedAt: number
  endedAt?: number
  exitCode?: number
  state: TerminalState
  current: boolean
}
export interface EngineeringActivity {
  revision?: number
  /** Receipt changes can arrive without a file change or a new terminal. */
  eventCursor?: number
  entries?: EntryRun[]
  count: number
  lost: UnavailableTask[]
}
export interface TerminalSnapshot {
  version: number
  runs: TerminalRun[]
  output: string
  cursor: number
  truncated: boolean
}
export type TerminalAction =
  | { op: 'start'; tree: string; command: string | null; requestId: string; timeoutMs?: number }
  | { op: 'runs'; id?: string; cursor?: number; version?: number }
  | { op: 'write'; id: string; text: string }
  | { op: 'resize'; id: string; cols: number; rows: number }
  | { op: 'stop' | 'forget' | 'preview'; id: string }

export interface FileChange {
  path: string
  added?: number | undefined
  removed?: number | undefined
  untracked?: boolean
  restorable?: boolean
}
export interface ChangeList {
  base: string
  files: FileChange[]
  limited: boolean
}
export interface ReviewedFile {
  kind: 'edit' | 'create' | 'delete' | 'move'
  path: string
  from?: string
  diff: string
  limited: boolean
  executable?: boolean
}
export interface TransferReview {
  base: string
  branch: string
  validation?: 'partial' | 'untested' | 'passed' | 'failed' | 'stale'
  already?:string[]
  checks?: EngineeringCheck[]
  files: ReviewedFile[]
  conflicts: { path: string; reason: string }[]
  token?: string
}
export interface TransferRecord {
  id: string
  branch: string
  base: string
  source: string
  createdAt: number
  state: 'applying' | 'applied' | 'reverting' | 'reverted'
  paths: string[]
}
export interface Transfer { op: 'adopt' | 'retract'; token: string; branch: string; diff: string }
export interface ChangePatch {
  transfer?: Transfer
  conflict?: boolean
  diff: string
  limited: boolean
  action?: 'discard' | 'undo'
  token?: string
}

/** Host-side capabilities for a single live foreground turn. Never serialised or sent to the model. */
export interface EngineeringScope {
  root: string
  sessionId: string
  signal: AbortSignal
  allowed(): boolean
  approve(title: string): Promise<boolean>
  report(title: string): void
}
export type EngineeringHandler = (scope: EngineeringScope, input: Record<string, unknown>) => Promise<Record<string, unknown>>
