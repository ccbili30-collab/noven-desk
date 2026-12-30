import { join } from 'node:path'
import { parseLsofListeningOutput, parseNetstatListeningOutput } from './orca/listeners.ts'
import { windowsLinks, windowsFamily, system } from './windows-processes.ts'
import { isPrivateListener } from './preview-listeners.ts'
import { execFile } from 'node:child_process'
import { promisify, stripVTControlCharacters } from 'node:util'
import { localEnvironment } from './native.ts'
import { readProcessTable } from './orca/pty-descendant-fresh-table.ts'
import { collectDescendantRows } from './orca/pty-descendant-termination.ts'
import { extractTerminalHttpLinks } from './orca/terminal-http-url-extraction.ts'

const exec = promisify(execFile)
const allowed = new Set(['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', '[::]'])
type LocalPage = { url: string; port: number }

// Log messages are untrusted hints. Never follow a link, forward credentials, or put
// the studio's 127.0.0.1 cookies on another port. Only the user can open the preview.
function links(text: string) {
  const found = new Map<number, LocalPage>()
  for (const link of extractTerminalHttpLinks(stripVTControlCharacters(text))) {
    const page = new URL(link.url)
    const port = Number(page.port)
    if (!allowed.has(page.hostname) || !port || page.username || page.password || page.search || page.hash) continue
    page.hostname = 'localhost'
    found.set(port, { url: page.href, port })
    if (found.size === 6) break
  }
  return [...found.values()]
}

/** Require the listening sockets (including both localhost address families) to belong to this task. */
async function ownsListener(pid: number, port: number): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await exec(join(system, 'netstat.exe'), ['-ano'], {
        env: localEnvironment(),
        timeout: 1800,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      })
      const listeners = parseNetstatListeningOutput(stdout)
      if (!listeners.some((row) => row.port === port)) return false
      return isPrivateListener(listeners, port, windowsFamily(pid, await windowsLinks()))
    }
    const lsof = process.platform === 'darwin' ? '/usr/sbin/lsof' : '/usr/bin/lsof'
    const { stdout } = await exec(lsof, ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-Fpn'], {
      env: localEnvironment(),
      timeout: 1500,
      maxBuffer: 128 * 1024,
    })
    const listeners = parseLsofListeningOutput(stdout)
    const { rows, capturedAtMs } = await readProcessTable()
    const { descendants, rootPgid } = collectDescendantRows(pid, rows, capturedAtMs)
    const family = new Set([pid, ...descendants.filter((row) => !row.zombie).map((row) => row.pid)])
    return !!rootPgid && isPrivateListener(listeners, port, family)
  } catch {
    return false
  }
}

/** One bounded discovery pass per group of terminal messages, no idle polling or network probes. */
export class LocalPreview {
  private tail = ''
  private timer?: NodeJS.Timeout | undefined
  private checking = false
  private closed = false
  private attempts = 0
  private page?: LocalPage | undefined
  constructor(
    private readonly pid: number,
    private readonly ready: (port?: number) => void,
  ) {}

  append(chunk: string) {
    if (this.closed || this.page || this.attempts >= 12) return
    this.tail = (this.tail + chunk.slice(-8192)).slice(-8192)
    if (this.timer || this.checking || !/https?:\/\//i.test(this.tail)) return
    this.timer = setTimeout(() => {
      void this.find()
    }, 120)
  }

  private async find() {
    this.timer = undefined
    this.checking = true
    const candidates = links(this.tail)
    this.tail = ''
    for (const page of candidates) {
      if (this.closed || this.attempts++ >= 12) break
      if ((await ownsListener(this.pid, page.port)) && !this.closed) {
        this.page = page
        this.ready(page.port)
        break
      }
    }
    this.checking = false
    if (this.tail) this.append('')
  }

  async verified() {
    const current = this.page
    if (!current || this.closed) return
    if ((await ownsListener(this.pid, current.port)) && !this.closed && current === this.page) return current
    if (!this.closed && current === this.page) {
      this.page = undefined
      this.ready()
    }
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.tail = ''
  }
}
