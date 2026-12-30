import { homedir } from 'node:os'
import { access, stat } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { isAbsolute, join, delimiter } from 'node:path'

export function buildAugmentedPathList(): string[] {
  const home = homedir()
  const existing = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const extra =
    process.platform === 'win32'
      ? [join(home, 'AppData', 'Roaming', 'npm'), join(home, '.local', 'bin')]
      : [
        join(home, '.local', 'bin'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        join(home, '.npm-global', 'bin'),
        join(home, '.volta', 'bin'),
        join(home, '.asdf', 'shims'),
        join(home, '.bun', 'bin'),
      ]
  return Array.from(new Set([...existing, ...extra]))
}

export async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
    return isAbsolute(filePath) && (await stat(filePath)).isFile()
  } catch {
    return false
  }
}

export async function resolveCliBinary(command: string): Promise<string | null> {
  const dirs = buildAugmentedPathList()
  const candidates =
    process.platform === 'win32'
      ? [`${command}.cmd`, `${command}.exe`, command]
      : [command]
  for (const dir of dirs) {
    for (const name of candidates) {
      if (!isAbsolute(dir)) continue
      const full = join(dir, name)
      if (await isExecutable(full)) return full
    }
  }
  return null
}

export function validCliOption(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/u.test(value)
}


/** Share only the minimal command runtime with a worker. Each provider opts into its own credentials. */
export function commandEnvironment(extra: readonly string[] = []) {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'SHELL', 'TMP', 'TMPDIR', 'TEMP', 'USERPROFILE',
    'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'SystemRoot', 'PATHEXT', 'WINDIR', 'COMSPEC',
    'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', ...extra]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  env.PATH = buildAugmentedPathList().filter(name => isAbsolute(name)).join(delimiter)
  env.NO_COLOR = '1'
  return env
}
