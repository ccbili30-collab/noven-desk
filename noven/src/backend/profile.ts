import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { readProjectText, replaceProjectText, resolveAppHome } from 'noven-ledger'

export const productName = process.env.NOVEN_CHANNEL === 'test' ? 'Noven Test' : 'Noven'

function appDirectory(): string {
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support')
  if (process.platform === 'win32') return process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
}

/** The installer, desktop window and local preview agree on one private data directory. */
export function configureProfile(appPath = appDirectory()) {
  const env = process.env
  const root = resolve(env.NOVEN_DATA_ROOT?.trim() || (env.NOVEN_HOME?.trim()
    ? join(env.NOVEN_HOME, 'profile') : join(appPath, productName)))
  env.NOVEN_DATA_ROOT = root
  env.NOVEN_PROJECTS_ROOT ||= env.NOVEN_HOME ? join(env.NOVEN_HOME, 'projects') : join(root, 'projects')
  env.NOVEN_HOME ||= join(root, 'library')
  return root
}

/** Browser drafts and workbench preferences belong to the same local origin across launches. */
export async function windowPort(desktop: boolean) {
  const file = join(resolveAppHome(), desktop ? 'desktop-port' : 'preview-port')
  const saved = await readProjectText(file)
  const port = Number(saved)
  if (saved !== null && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw new Error('本机窗口端口记录无效')
  return {
    port,
    async remember(actual: number) {
      if (actual !== port) await replaceProjectText(file, saved, String(actual))
    },
  }
}
