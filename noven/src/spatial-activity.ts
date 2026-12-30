/** Project the actual tool invocation and its committed receipt, never the provider's prose. */
export interface AiActiveOp {
  readonly callId: string
  readonly tool: string
  readonly room?: string
  readonly stickerIds: readonly string[]
  readonly startedAt: number
}

export interface AiSpatialDelta {
  readonly kind: string
  readonly cap?: string
  readonly id?: string
  readonly title?: string
  readonly from?: { readonly col: number; readonly row: number; readonly w: number; readonly h: number }
  readonly to?: { readonly col: number; readonly row: number; readonly w: number; readonly h: number }
}

export interface AiSettledResult {
  /** Already shown on the original. Refresh without staging a second gesture. */
  readonly visibleAtSource?: boolean
  readonly seq: number
  readonly project?: string
  readonly room?: string
  readonly callId: string
  readonly tool: string
  readonly durationMs: number
  readonly spatialDeltas: readonly AiSpatialDelta[]
}

export interface CaptureRegion {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface CaptureEvent {
  kind: 'capture'
  requestId: string
  stickerId?: string
  path?: string
  region?: CaptureRegion
}

export type WorkspaceChange =
  | { kind: 'reload_layout' }
  | { kind: 'appearance' }
  | CaptureEvent
  | { kind: 'ai_active'; ops: readonly AiActiveOp[] }
  | { kind: 'ai_result'; result: AiSettledResult }

export interface WorkspaceUpdates {
  readonly channel: string
  readonly seq: number
  readonly events: readonly WorkspaceChange[]
}

/** Interactive programs are project files. A simulator ID never addresses a managed character. */
export const STAGE_WRITE_TOOLS = ['novex_card_init', 'novex_card_pack'] as const
export const writesStage = (name: string) => STAGE_WRITE_TOOLS.some(tool => tool === name)

type Fields = Readonly<Record<string, unknown>>
const object = (value: unknown): Fields => value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {}
const id = (value: unknown) => typeof value === 'string' && value ? value : undefined

/** @returns Only explicit targets. A cross-project selector needs a receipt to establish its project. */
export function activeOperation(callId: string, tool: string, input: unknown): AiActiveOp {
  const args = object(input)
  const startedAt = Date.now()
  if (args.project || writesStage(tool)) return { callId, tool, stickerIds: [], startedAt }
  const stickerIds = new Set<string>()
  const add = (value: unknown) => { const key = id(value); if (key) stickerIds.add(key) }
  add(args.stickerId)
  if (tool === 'arrange_canvas' && Array.isArray(args.ops)) for (const op of args.ops) add(object(op).id)
  const source = id(args.from) ?? id(args.path)
  if (tool === 'set_file_view' && source) add('file-' + source)
  if (tool === 'workspace_action' && source && !String(args.op).startsWith('create_')) {
    add('file-' + source)
    add('dir-' + source)
  }
  return {
    callId, tool, stickerIds: [...stickerIds], startedAt,
    ...(typeof args.room === 'string' && { room: args.room }),
  }
}

function location(tool: string, meta: Fields): AiSpatialDelta[] {
  if (Array.isArray(meta.spatial_deltas)) return meta.spatial_deltas.filter(delta =>
    typeof object(delta).kind === 'string' && !!id(object(delta).id)) as AiSpatialDelta[]
  if (tool === 'set_masthead') return [{ kind: 'masthead', id: 'masthead' }]
  if (tool !== 'workspace_action' && tool !== 'create_theme' && tool !== 'set_file_view' && !writesStage(tool)) return []
  const path = id(meta.path) ?? id(meta.folderPath)
  const op = id(meta.op_type)
  if (!path || !op) return []
  const dir = path === meta.folderPath || meta.directory === true || op.includes('theme') || op.includes('spoke') || op === 'create_dir'
  return [{ kind: op, id: (dir ? 'dir-' : 'file-') + path }]
}

/**
 * [设计意图] 贴纸只为已落地的变化作出反馈。以落盘回执里的真实路径、编号和范围为准。
 * 读取、发起请求、报错、空回执都不能冒充写入。匹配不到具体对象时保留会话进度。
 * @returns One animation receipt shared by built-in and external tools, or no edit.
 */
export function settledOperation(op: AiActiveOp, details: unknown, seq: number): AiSettledResult | undefined {
  const meta = object(details)
  if (meta.ok === false || meta.status !== 'saved') return
  const spatialDeltas = location(op.tool, meta)
  if (!spatialDeltas.length) return
  const project = id(meta.project_root)
  const room = typeof meta.room === 'string' ? meta.room : op.room
  return {
    seq, callId: op.callId, tool: op.tool,
    ...(project && { project }), ...(room !== undefined && { room }),
    durationMs: Math.max(0, Date.now() - op.startedAt), spatialDeltas,
  }
}
