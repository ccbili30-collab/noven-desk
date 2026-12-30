import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { chmod, cp, mkdir, readdir, stat } from 'node:fs/promises'

const source = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'))

/** Stage only executable runtime assets for the platform being built. Fail before signing if incomplete. */
export async function stageTerminal(app) {
  const dest = join(app, 'node_modules', 'node-pty')
  const windows = process.platform === 'win32'
  const platform = 'prebuilds/' + process.platform + '-' + process.arch
  const native = await stat(join(source, platform, 'pty.node')).then(() => platform, () => 'build/Release')
  const copy = async file => {
    const out = join(dest, file)
    await mkdir(dirname(out), { recursive: true })
    await cp(join(source, file), out)
  }
  for (const file of ['package.json', 'LICENSE']) await copy(file)
  for (const file of await readdir(join(source, 'lib'), { recursive: true })) {
    if (file.endsWith('.js') && !file.endsWith('.test.js')) await copy(join('lib', file))
  }
  await copy(join(native, 'pty.node'))
  if (windows) {
    for (const file of ['conpty.node', 'conpty_console_list.node', 'winpty.dll', 'winpty-agent.exe', 'conpty/OpenConsole.exe', 'conpty/conpty.dll']) {
      await copy(join(native, file))
    }
  }
  if (process.platform === 'darwin') {
    const file = join(native, 'spawn-helper')
    await copy(file)
    await chmod(join(dest, file), 0o755)
  }
}
