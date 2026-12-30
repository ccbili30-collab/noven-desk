import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { configureProfile } from './backend/profile.ts'
import trash from 'trash'
import { startStudio } from './backend/server.ts'

export let notifyPreview: ((channel: string) => void) | undefined

configureProfile()
if (process.argv[2] === 'agent') {
  try {
    const { providerCommand } = await import('./intelligence/providers.ts')
    await providerCommand(process.argv.slice(3))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
} else await preview()

async function preview() {
  const { values } = parseArgs({ options: {
    port: { type: 'string' }, 'no-open': { type: 'boolean' },
  } })
  const port = Number(values.port ?? 0)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('端口无效')
  const studio = await startStudio({
    ...(process.env.NOVEN_PREVIEW_RUN && { preview: notify => { notifyPreview = notify } }),
    ...(values.port !== undefined ? { port } : {}), web: join(import.meta.dirname, 'web'), trashItem: path => trash(path, { glob: false }) })
  process.once('SIGINT', studio.close)
  process.once('SIGTERM', studio.close)
  // A managed preview is opened through its owner after verifying the window. Keep the ticket out of terminal history.
  console.log('诺文已启动', process.env.NOVEN_PREVIEW_RUN ? studio.origin : studio.url)
  if (!values['no-open']) {
    const [cmd, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler']
      : [process.platform === 'darwin' ? 'open' : 'xdg-open']
    const child = spawn(cmd!, [...args, studio.url], { stdio: 'ignore', detached: true })
    child.once('error', () => console.warn('请在本机浏览器打开上面的完整地址。'))
    child.unref()
  }
}
