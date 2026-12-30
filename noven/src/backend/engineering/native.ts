import { userInfo } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export class EngineeringError extends Error {
  constructor(readonly reason: string, readonly status = 409) { super(reason) }
}

const exec = promisify(execFile)

// The helper, Git and the PTY share the same explicit environment. The command may still load the user's shell profile.
export function localEnvironment() {
  const env: Record<string,string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value && /^(?:HOME|PATH|USER|LOGNAME|LANG|LC_\w+|TMP|TMPDIR|TEMP|TZ|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|HOMEPATH|HOMEDRIVE)$/i.test(key)) env[key] = value
  }
  if (process.platform === 'darwin') {
    const home = env.HOME && isAbsolute(env.HOME) ? env.HOME : userInfo().homedir
    const tools = ['/opt/homebrew/bin', '/usr/local/bin']
    if (!home.includes(':')) tools.unshift(join(home, '.local/bin'))
    env.PATH = [...new Set([...(env.PATH || '/usr/bin:/bin').split(':'), ...tools])].join(':')
  }
  return env
}

export async function git(cwd: string, args: string[]) {
  return (await exec('git', ['--no-pager', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
    '-c', 'core.fsmonitor=false', ...args], {
    cwd, env: { ...localEnvironment(), GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
    timeout: 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  })).stdout
}
