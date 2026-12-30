/** Private desktop-to-workspace calls. Only a trusted local owner may redeem a build approval. */
export type PreviewTask = {
  root: string
  directoryId: string
} & (
  | { op: 'plan' }
  | { op: 'build'; requestId: string; stamp: string }
  | { op: 'attach' | 'stop'; id: string }
)

export type PreviewJob = {
  command?: string
  stamp?: string
  id?: string
  url?: string
  state?: 'ready' | 'ended' | 'stopped' | 'unknown'
  failure?: string
}
export type PreviewProgress =
  | 'checking'
  | 'controls'
  | 'bundling'
  | 'listening'
  | 'noNode'
  | 'noNpm'
  | 'codeIssue'
export type PreviewReporter = (step: PreviewProgress) => void
export type PreviewService = (
  task: PreviewTask,
  signal: AbortSignal,
  progress?: PreviewReporter
) => Promise<PreviewJob>
