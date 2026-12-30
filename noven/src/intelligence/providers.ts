/**
 * [设计意图] 诺文决定安装哪些执行程序。作品、对话和网页请求都不得指定要运行的命令。
 * 只记录对本机程序的连接。停用、移除只影响这张清单，不删除程序、作品或会话。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { readProjectText, replaceProjectText, resolveAppHome, withStorageQueue } from 'noven-ledger'
import { isExecutable, resolveCliBinary } from './cli/binaries.ts'
import { isSupportedExternalAgent } from './cli/catalog.ts'

export const adapterRoot = join(import.meta.dirname, '../assets/agents')
type Recipe = Pick<Provider, 'title' | 'args' | 'env'> & {
  variables?: Record<string, string>
  workspaceTools?: 'stdio' | 'extension'
  previousArgs?: string[]
}
const presets = new Map<string, Recipe>([
  ['codex', { title: 'Codex', args: [], env: [] }],
  ['claude', { title: 'Claude Code', args: [], env: [] }],
  ['agy', { title: 'Antigravity', args: [], env: [] }],
])
// Optional recipes are plain data. A missing recipe cannot prevent opening a project.
function recipeNames(): string[] {
  try { return readdirSync(adapterRoot).sort() }
  catch { return [] }
}
for (const name of recipeNames()) {
  if (!/^[a-z][a-z0-9_-]*\.json$/.test(name)) continue
  try {
    const recipe = JSON.parse(readFileSync(join(adapterRoot, name), 'utf8'))
    const id = name.slice(0, -5)
    if (recipe.id === id && !presets.has(id) && typeof recipe.title === 'string') presets.set(id, recipe)
  } catch { console.warn('无法读取助手说明文件', name) }
}
export const isPreset = (key: string) => presets.has(key)

// A build without optional recipes can register an unrelated custom program with the same id.
// Only an actual preset connection may adopt its new arguments and temporary project access.
function connection(provider: Provider) {
  const recipe = presets.get(provider.id)
  if (!recipe?.workspaceTools) return recipe
  if (provider.title !== recipe.title || JSON.stringify(provider.env) !== JSON.stringify(recipe.env)) return
  if ([recipe.args, recipe.previousArgs].some(args => args && JSON.stringify(provider.args) === JSON.stringify(args))) return recipe
}

export function launchOptions(provider: Provider) {
  const recipe = connection(provider)
  if (!recipe) return { args: provider.args }
  return {
    args: recipe.args.map(arg => arg.startsWith('@assets/') ? join(adapterRoot, arg.slice(8)) : arg),
    variables: recipe.variables,
    workspaceTools: recipe.workspaceTools,
  }
}

export interface Provider {
  readonly id: string
  readonly title: string
  readonly command: string
  readonly args: string[]
  readonly env: string[]
  readonly kind: 'structured' | 'text' | 'noven'
  readonly disabled: boolean
}

function parse(value: unknown): Provider {
  if (!value || typeof value !== 'object') throw new Error('需要一个助手说明文件')
  const { id, title, command, args = [], env = [], kind = 'text', disabled = false } = value as Partial<Provider>
  if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(id) || typeof title !== 'string'
    || !title.trim() || title.length > 80 || typeof command !== 'string' || !isAbsolute(command)
    || command.includes('\0') || !Array.isArray(args) || args.some(arg => typeof arg !== 'string' || arg.includes('\0'))
    || !Array.isArray(env) || env.some(name => typeof name !== 'string' || !/^[A-Z_][A-Z0-9_]+$/.test(name)
      || /^(?:NOVEN_|ELECTRON_|NODE_OPTIONS|LD_|DYLD_)/.test(name))
    || !['text', 'noven', 'structured'].includes(kind) || typeof disabled !== 'boolean'
    || isSupportedExternalAgent(id) !== (kind === 'structured')) {
    throw new Error('助手编号、名称、程序绝对路径、参数或协议无效')
  }
  return { id, title: title.trim(), command, args, env, kind, disabled }
}

const location = () => join(resolveAppHome(), 'agents.json')
async function catalog() {
  const raw = await readProjectText(location())
  if (raw === null) return { raw, providers: [] as Provider[] }
  const data = JSON.parse(raw)
  if (data?.version !== 1 || !Array.isArray(data.providers)) throw new Error('助手清单损坏，未执行任何程序')
  const providers: Provider[] = data.providers.map(parse)
  if (new Set(providers.map(item => item.id)).size !== providers.length) throw new Error('助手编号重复')
  return { raw, providers }
}

export async function installed() {
  // Resolve built-in connections on this installation, including existing text-only entries.
  // Removing a recipe must never turn its old entry into a custom program with a grant.
  return (await catalog()).providers.map((item): Provider =>
    connection(item)?.workspaceTools ? { ...item, kind: 'noven' } : item)
}

export async function available() {
  const active = (await installed()).filter(item => !item.disabled)
  const checks = await Promise.all(active.map(item => isExecutable(item.command)))
  return active.filter((_, i) => checks[i])
}

export async function discover() {
  const saved = await installed()
  const ids = [...new Set([...saved.map(item => item.id), ...presets.keys()])]
  return Promise.all(ids.map(async id => {
    const item = saved.find(p => p.id === id)
    const command = item?.command ?? (isPreset(id) ? await resolveCliBinary(id) : null)
    return { id, title: item?.title ?? presets.get(id)!.title, installed: !!item, disabled: !!item?.disabled,
      usable: !!command && await isExecutable(command), kind: item?.kind ?? (isSupportedExternalAgent(id) ? 'structured' : presets.get(id)?.workspaceTools ? 'noven' : 'text') }
  }))
}

/** Only this machine's command line may provide a custom executable or command arguments. */
export async function configure(action: string, subject: string, local?: { binary?: string }) {
  let addition: Provider | undefined
  if (action === 'install') {
    if (isPreset(subject)) {
      const command = local?.binary ? resolve(local.binary) : await resolveCliBinary(subject)
      if (!command) throw new Error('本机没有找到这个助手的命令行程序')
      addition = parse({ ...presets.get(subject), command, id: subject, kind: isSupportedExternalAgent(subject) ? 'structured' : 'text' })
    } else {
      if (!local) throw new Error('自定义程序须从本机命令行接入')
      addition = parse(JSON.parse(await readFile(resolve(subject), 'utf8')))
      if (isPreset(addition.id)) throw new Error('请为定制版使用独立的助手编号')
    }
    if (!await isExecutable(addition.command)) throw new Error('找不到可执行的助手程序')
  } else if (!['remove', 'enable', 'disable'].includes(action)) throw new Error('未知的助手操作')

  return withStorageQueue(location(), async () => {
    const { raw, providers } = await catalog()
    const id = addition?.id ?? subject
    const existing = providers.findIndex(item => item.id === id)
    if (existing === -1 && !addition) throw new Error('尚未接入该助手')
    if (existing >= 0 && addition) throw new Error('已接入该助手')
    if (addition) providers.splice(existing < 0 ? providers.length : existing, existing < 0 ? 0 : 1, addition)
    else if (action === 'remove') providers.splice(existing, 1)
    else providers[existing] = { ...providers[existing]!, disabled: action === 'disable' }
    await mkdir(resolveAppHome(), { recursive: true, mode: 0o700 })
    await replaceProjectText(location(), raw, JSON.stringify({ version: 1, providers }, null, 2))
    return id
  })
}

export async function providerCommand([action, subject, binary, ...rest]: string[]) {
  if (action === 'list' && !subject) {
    for (const row of await discover()) {
      console.log(row.id, row.title, row.installed ? row.disabled ? '已停用' : row.usable ? '已接入' : '程序缺失'
        : row.usable ? '可接入' : '未安装')
    }
    return
  }
  if (!action || !subject || rest.length || (binary && (action !== 'install' || !isPreset(subject)))) {
    throw new Error('用法为 agent list 或 agent install|remove|disable|enable 助手编号。也可用 agent install 本地说明文件。')
  }
  const id = await configure(action, subject, binary ? { binary } : {})
  console.log('助手连接已更新', id)
}
