import { fork, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { checkSource, followSource } from './preview-source.ts'
import { LocalPreview } from './local-preview.ts'
import { runningStudio } from '../instance.ts'
import { projectDirectoryId, resolveAppHome } from 'noven-ledger'
import type { Checkout, Recipe, TerminalRun, TerminalState } from 'noven-protocol'
import { RecentPtyOutputBuffer } from './orca/recent-pty-output-buffer.ts'
import { resolveProcessExitCause } from './orca/terminal-exit-cause.ts'
import { EngineeringError, localEnvironment } from './native.ts'
import type { TerminalInput, TerminalOutput } from './terminal-messages.ts'

/** A run owns one terminal host. Only its original IPC connection can write, resize or stop it. */
export class Run {
  readonly info: TerminalRun
  readonly buildRoot: string | undefined
  readonly entryFile?: string
  private readonly child: ChildProcess
  private readonly recent = new RecentPtyOutputBuffer()
  private readonly completion = Promise.withResolvers<void>()
  private readonly listening = Promise.withResolvers<void>()
  private readonly previewTicket: string | undefined
  private stopFollowing: (() => void) | undefined
  private local?: LocalPreview
  private tail = ''
  private cursor = 0
  private timer: NodeJS.Timeout | undefined
  private stopReason: 'stopped' | 'timeout' | undefined

  constructor(tree: Checkout, command: string | null, timeoutMs: number, readonly changed: (outputOnly?: boolean) => void, recipe?: Recipe, private readonly trial?: { output: (chunk: string) => void }) {
    this.info = { id: randomUUID(), tree: tree.id, cwd: tree.path, branch: tree.branch, head: tree.head, command, timeoutMs, state: 'starting', startedAt: Date.now() }
    if (recipe) {
      this.buildRoot = tree.buildRoot
      this.info.recipe = recipe.id
      const { id, label, key, path, fileId, stamp } = recipe
      this.entryFile = join(tree.path, path)
      this.info.entry = { id, ...(label && { label }), key, path, fileId, stamp }
    }
    this.child = fork(join(import.meta.dirname, 'terminal-host.mjs'), [], {
      env: { ...localEnvironment(), ELECTRON_RUN_AS_NODE: '1' },
      execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    this.child.on('message', (message: TerminalOutput) => this.receive(message))
    this.child.on('error', () => this.lost())
    this.child.once('close', () => this.lost())
    this.timer = setTimeout(() => { void this.stop('timeout') }, 10_000)
    const dataRoot = join(resolveAppHome(), trial ? 'window-tests' : 'candidates', tree.id)
    const preview = recipe?.id === 'preview'
    if (preview) this.previewTicket = join(dataRoot, 'library', 'preview-window')
    this.send({ op: 'start', cwd: tree.path, command, cols: 96, rows: 24, dataRoot, ...(preview && { preview: this.info.id }) })
  }

  async waitForPreview() {
    await Promise.race([this.listening.promise, this.finished])
    if (!this.info.previewPort || this.info.state !== 'running') throw new EngineeringError('launch')
  }

  async preview() {
    if (this.previewTicket && this.info.state === 'running') {
      const studio = await runningStudio(this.previewTicket, this.info.id).catch(() => undefined)
      if (studio && !this.info.endedAt && !this.stopReason) return studio
    }
    const page = await this.local?.verified()
    if (page && this.info.state === 'running') return page
    throw new EngineeringError('unverified')
  }

  async selection(location: unknown) {
    const before = this.info.point
    if (!before || before.location !== location || !this.buildRoot || this.info.state !== 'running') return { valid: false }
    const match = await checkSource(this.info.cwd, this.buildRoot, before.location)?.catch(() => undefined)
    const directory = await projectDirectoryId(this.info.cwd).catch(() => null)
    if (before !== this.info.point || this.stopReason || this.info.state !== 'running') return { valid: false }
    // Consume once. The exact location is now in the author's draft or was rejected as stale.
    delete this.info.point
    this.changed()
    return { valid: directory === this.info.tree && !!match && match.fileId === before.fileId && match.revision === before.revision }
  }

  private send(message: TerminalInput) {
    if (!this.child.connected) throw new EngineeringError('closed')
    this.child.send(message, error => { if (error) this.lost() })
  }

  private receive(message: TerminalOutput) {
    if (this.info.endedAt) return
    switch (message.op) {
      case 'ready':
        this.info.pid = message.pid
        if (!this.stopReason) {
          clearTimeout(this.timer)
          this.info.state = 'running'
          if (this.info.recipe === 'run') this.local = new LocalPreview(message.pid, port => {
            if (port) this.info.previewPort = port
            else delete this.info.previewPort
            this.changed()
          })
          if (this.info.timeoutMs) this.timer = setTimeout(() => { void this.stop('timeout') }, this.info.timeoutMs)
        }
        break
      case 'data':
        this.recent.append(message.text)
        this.trial?.output(message.text)
        this.local?.append(message.text)
        this.cursor += message.text.length
        if (this.previewTicket && !this.info.previewPort) {
          this.tail = (this.tail + message.text).slice(-256)
          if (/http:\/\/127\.0\.0\.1:\d+/.test(this.tail)) {
            this.tail = ''
            void this.preview().then(({ port }) => {
              if (this.info.endedAt || this.stopReason) return
              this.info.previewPort = port
              this.listening.resolve()
              this.changed()
              if (this.previewTicket && this.buildRoot) {
                this.stopFollowing ??= followSource(this.previewTicket, this.info.id, this.info.cwd, this.buildRoot, point => {
                  if (this.stopReason || this.info.endedAt) return
                  if (point) this.info.point = point
                  else delete this.info.point
                  this.changed()
                })
              }
            }).catch(() => {})
          }
        }
        break
      case 'error':
        this.info.issue = 'launch'
        return this.finish('failed')
      case 'exit': {
        const cause = resolveProcessExitCause(message)
        if (cause.kind === 'exited') this.info.exitCode = cause.exitCode
        if (cause.kind === 'signaled') this.info.signal = cause.signal
        if (!message.verified || cause.kind === 'unknown') return this.finish('unknown')
        if (this.stopReason) return this.finish(this.stopReason)
        if (message.cleaned) {
          this.info.issue = 'background'
          return this.finish('stopped')
        }
        if (this.previewTicket && !this.info.previewPort && this.info.exitCode === 0) {
          this.info.issue = 'unverified'
          return this.finish('failed')
        }
        return this.finish(this.info.exitCode === 0 ? 'succeeded' : 'failed')
      }
    }
    this.changed(message.op === 'data')
  }

  private lost() {
    if (this.info.endedAt) return
    if (this.child.connected) this.child.disconnect()
    this.finish('unknown')
  }

  private finish(state: TerminalState) {
    clearTimeout(this.timer)
    this.stopFollowing?.()
    this.local?.close()
    delete this.info.previewPort
    delete this.info.point
    this.info.state = state
    this.info.endedAt = Date.now()
    this.changed()
    this.completion.resolve()
  }

  get finished() { return this.completion.promise }

  stop(reason: 'stopped' | 'timeout' = 'stopped') {
    if (!this.stopReason && !this.info.endedAt) {
      this.local?.close()
      delete this.info.point
      this.info.state = 'stopping'
      this.stopReason = reason
      this.changed()
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.lost(), 10000)
      try { this.send({ op: 'stop' }) } catch { this.lost() }
    }
    return this.completion.promise
  }

  control(message: Extract<TerminalInput, { op: 'write' | 'resize' }>) {
    if (this.info.state !== 'running') throw new EngineeringError('closed')
    this.send(message)
  }

  read(offset: number) {
    const text = this.recent.read()
    const start = this.cursor - text.length
    const truncated = offset < start || offset > this.cursor
    return { output: truncated ? text : text.slice(offset - start), cursor: this.cursor, truncated }
  }
}
