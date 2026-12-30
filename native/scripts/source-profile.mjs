import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function sourceEnvironment(env) {
  const data = join(env.HOME || homedir(), 'Library/Application Support/Noven Source')
  // [设计意图] 快捷键和语音等服务也用用户主目录。只给运行中的源码窗口换目录，
  // 编译仍使用开发者自己的环境；试用版和系统里的登录与配置留在原处。
  const home = join(data, 'home')
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const source = { ...env, HOME: home, CFFIXED_USER_HOME: home,
    ORCA_DEV_USER_DATA_PATH: data, ORCA_USER_DATA_PATH: data }
  for (const key of [
    'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'ORCA_CLI_COMMAND', 'NOVEN_DATA_ROOT', 'NOVEN_HOME',
    'NOVEN_PROJECTS_ROOT', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME'
  ]) delete source[key]
  return source
}
