/** Keep visible operation outcomes separate from the model's private reasoning. */
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { workspaceDefaults } from 'noven-ledger/workspace'
import type { WorkspaceReference } from 'noven-ledger/workspace-model'
import type { ExternalCliEvent } from './cli-runner.ts'

type Tool = Extract<ExternalCliEvent, { type: 'tool_start' | 'tool_end' }>
type State = '未确认' | '已完成' | '失败' | '诺文已保存'
interface Action { name: string; files: string[]; state: State }

const workspaceChanges = new Map([
  ['noven_canvas_arrange', '调整工作台上的贴纸'],
  ['noven_canvas_set_masthead', '更换房间装饰'],
  ['noven_workspace_theme', '创建主题房间'],
  ['noven_workspace_action', '修改工作区文件或目录'],
  ['noven_canvas_capture', '保存画布截图'],
  ['novex_card_init', '创建互动贴纸'],
  ['novex_card_pack', '打包互动贴纸'],
  ['novex_card_preview', '预览互动贴纸'],
  ['noven_sim_control', '操作互动贴纸'],
  ['notify', '刷新工作台'],
])

const fileActions = new Map([
  ['create_document', '新建文稿'], ['create_dir', '新建文件夹'], ['create_theme', '创建主题房间'],
  ['promote_theme', '设为主题'], ['rename_theme', '更改主题显示名'], ['demote_theme', '取消主题'],
  ['create_spoke', '新建工作台'], ['reorder_spoke', '调整工作台顺序'], ['duplicate', '复制原件'],
  ['move_into_folder', '移动原件'], ['rename', '重命名原件'], ['present', '更改原件的显示方式'],
  ['promote_to_folder', '升为文件夹或工作台'], ['demote_folder', '移出工作台或还原单文件'],
])
const boardActions = new Map([
  ['compose', '整理桌面'],
  ['face', '更换贴纸卡面'],
  ['portal', '创建链接贴纸'], ['retarget', '更改链接目标'], ['remove', '移除贴纸'], ['web', '加入网页'],
  ['move', '移动贴纸'], ['resize', '调整贴纸尺寸'], ['place', '摆放贴纸'], ['label', '更改贴纸显示名'],
])

function target(id: unknown) {
  return typeof id === 'string' && /^(file|dir)-/u.test(id) ? id.slice(id.indexOf('-') + 1) : undefined
}

/** Identify the requested effect without exposing arbitrary file contents in the approval. */
export function workspaceChangeTitle(root: string, name: string, input: Record<string, unknown>, refs?: readonly WorkspaceReference[]): string {
  if (name === 'noven_engineering' && typeof input.title === 'string') return input.title
  const body = workspaceDefaults(input, refs ? { refs } : {})
  let label = workspaceChanges.get(name) ?? '更改当前工作区'
  let targets = [body.path, body.outputPath, body.name, body.card_id]
  if (name === 'noven_canvas_arrange' && Array.isArray(body.ops)) {
    const ops = body.ops
    const one = ops.length === 1 && ops[0]
    const desk = body.desk || body.room || '项目页'
    if (one) label = boardActions.get(one.kind) ?? label
    else label += `（${ops.length} 项）`
    targets = ops.slice(0, 100).flatMap(op => [target(op?.cap) ?? desk, target(op?.id), target(op?.source)])
  } else if (name === 'noven_workspace_action') {
    if (typeof body.op === 'string') label = fileActions.get(body.op) ?? label
    if (body.op === 'set_spoke') label = body.connected === false ? '断开目录连线' : '连线到主题'
    const src = body.op === 'move_into_folder' ? body.from : body.op === 'create_theme' ? body.name ?? body.path : body.path
    const dest = body.op === 'promote_to_folder' ? body.targetParent : body.op === 'rename' ? body.name
      : ['move_into_folder', 'demote_folder', 'duplicate'].includes(String(body.op)) ? body.toDir : undefined
    targets = [src, dest === '' ? '项目根目录' : dest]
  } else if (name === 'noven_canvas_set_masthead') {
    targets = [body.room || '项目页']
  }
  return description({ name: label, files: names(root, targets), state: '未确认' })
}

function nameOf(raw: string, previous?: string) {
  if (!raw || raw === 'MCP') return previous ?? '工具'
  if (raw === 'noven_engineering') return '操作工程'
  if (raw === 'noven_canvas_get_state') return '查看工作台'
  if (raw === 'noven_canvas_capture') return '查看画布截图'
  if (raw === 'novex_card_validate') return '检查互动贴纸'
  if (raw === 'noven_sim_status') return '查看运行状态'
  if (raw === 'noven_help') return '读取使用说明'
  if (raw === 'capture') return '保存画布截图'
  const label = workspaceChanges.get(raw)
  if (label) return label
  if (raw === 'file_change') return '文件变更'
  if (raw === 'Bash') return '执行命令（Bash）'
  return /^[a-zA-Z0-9_.-]{1,72}$/.test(raw) ? '工具 ' + raw : previous ?? '工具'
}

function names(root: string, paths: unknown[]) {
  const files = new Set<string>()
  for (const path of paths) {
    if (typeof path !== 'string' || !path.trim() || /[\p{Cc}\p{Cf}<>|?*"']/u.test(path)) continue
    const local = relative(root, resolve(root, path))
    if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep) || local.length > 280) continue
    const display = local.split(sep).join('/')
    if (display.includes(':') || /\[(?:noven|dsh)-ref/.test(display)) continue
    files.add(display)
  }
  return [...files]
}

function description(row: Action) {
  const paths = row.files.slice(0, 5)
  if (row.files.length > paths.length) paths.push('另有 ' + (row.files.length - paths.length) + ' 项')
  return [row.name, ...paths].join(' · ')
}

/**
 * [设计意图] 进程吐出的文字不代表落盘。只接纳结构化操作，区分工具自报和宿主明确保存，
 * 没拿到结果就保留为未确认。即使界面停止读流，也要收完已进场的写入再交班。
 * 仅保留项目内相对文件名和工具类别，不接力命令、输出、正文与思考过程。
 * @param root Absolute workspace path belonging to the session.
 * @returns One run's bounded handoff and safe progress lines.
 */
export function actionLog(root: string) {
  const actions = new Map<string | symbol, Action>()
  const groups = new Map<string, string>()
  const calls = new Set<string>()
  return {
    get size() { return actions.size + groups.size },
    team(id: string, message: string) { groups.set(id, message) },
    record(event: Tool) {
      // A successful transport does not imply that the workers finished.
      if (event.toolName === 'noven_team' || calls.has(event.toolCallId)) {
        if (event.toolCallId) calls.add(event.toolCallId)
        return
      }
      const key = event.toolCallId || Symbol()
      const previous = actions.get(key)
      const args = event.type === 'tool_start' && event.args && typeof event.args === 'object'
        ? event.args as Record<string, unknown> : {}
      const files = names(root, [...event.paths ?? [], args.file_path, args.path, args.TargetFile, args.AbsolutePath])
      const row: Action = {
        name: nameOf(event.toolName, previous?.name),
        files: files.length ? files : previous?.files ?? [],
        state: event.type === 'tool_start' || event.isError === undefined ? '未确认' : event.isError ? '失败' : '已完成',
      }
      if (event.type === 'tool_start' && previous && previous.state !== '未确认') return
      actions.set(key, row)
      // The streamed start can precede the same invocation with full arguments.
      // Keep the richer file list for its receipt, without announcing another start.
      if (previous && previous.state === row.state && (event.type === 'tool_start' || description(previous) === description(row))) return
      const label = event.type === 'tool_start' ? '开始' : row.state
      return '- ' + label + ' · ' + description(row).replace(/[\\*_~[\]()#`]/g, '\\$&') + '\n'
    },
    saved(name: string, receipt: Record<string, unknown>) {
      const files = names(root, [receipt.path, receipt.room, receipt.imagePath])
      const action = typeof receipt.op_type === 'string' ? fileActions.get(receipt.op_type) : undefined
      actions.set(Symbol(), { name: action ?? nameOf(name), state: '诺文已保存', files })
    },
    summary() {
      if (!actions.size && !groups.size) return
      const rows = [...actions.values()]
      const lines = [...groups.values()].slice(-10)
      if (!actions.size) return lines.join('\n')
      let available = 3400 - lines.join('\n').length
      for (const action of rows.reverse()) {
        const line = action.state + ' · ' + description(action)
        if (line.length > available || lines.length === 28) break
        lines.unshift(line)
        available -= line.length + 1
      }
      if (rows.length + Math.min(10, groups.size) > lines.length) lines.unshift('另有 ' + (rows.length + Math.min(10, groups.size) - lines.length) + ' 条较早操作未列出。')
      if (rows.every(row => row.state === '诺文已保存')) return lines.join('\n')
      return ['上一轮外部工具记录。已完成仅表示执行者回报成功，核对项目后再判断作品和测试状态。', ...lines].join('\n')
    },
  }
}
