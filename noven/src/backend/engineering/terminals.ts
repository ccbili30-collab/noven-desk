import type { Checkout, EntryRun, Recipe, TerminalSnapshot } from 'noven-protocol'
import { relative, sep } from 'node:path'
import { insideDirectory, projectDirectoryId } from 'noven-ledger'
import { sourceFile } from './source.ts'
import { inputAllowed } from './git.ts'
import { prepareCheck } from './verification.ts'
import { EngineeringEvents } from './events.ts'
import { Run } from './run.ts'
import { EngineeringError } from './native.ts'

export type LaunchGuard = (tree: Checkout, recipe: Recipe) => void

type Fields = Record<string, unknown>
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new EngineeringError('invalid', 400)
  return value
}

/** Only bounded, ephemeral output. No credentials or command transcripts in the project, history or disk. */
export class Terminals {
  readonly events: EngineeringEvents
  constructor(readonly root: string, readonly owner: string, private readonly activity: () => void) {
    this.events = new EngineeringEvents(activity)
  }

  // Evict command text and output independently of the opaque replay guard.
  private readonly launched = new Set<string>()
  private readonly manual = new WeakSet<Run>()
  private readonly recording = new Set<Promise<void>>()
  private readonly sessions = new WeakMap<Run, string>()
  private readonly tasks = new Map<string, Run>()
  private version = 0
  private readonly waiting = new Set<() => void>()
  private notice: NodeJS.Timeout | undefined
  private closed = false

  private readonly changed = (outputOnly = false) => {
    this.version++
    if (!outputOnly) this.activity()
    if (this.waiting.size && !this.notice) {
      this.notice = setTimeout(() => {
        this.notice = undefined
        for (const wake of this.waiting) wake()
      }, 32)
    }
  }

  // Nested registrations give one disk entry different paths and document IDs.
  // Only project the live stop handle after both views identify the same ordinary file.
  private async visibleEntry({ info, entryFile }: Run, root: string, owner: string) {
    const { entry, cwd, tree, endedAt, state } = info
    if (!entry || !entryFile) return
    if (cwd === root) return tree === owner ? entry : undefined
    if ((endedAt && state !== 'unknown') || !insideDirectory(root, entryFile)) return
    if (await projectDirectoryId(cwd) !== tree) return
    const path = relative(root, entryFile).split(sep).join('/')
    const original = await sourceFile(cwd, entry.path)
    if (original?.fileId !== entry.fileId) return
    const current = await sourceFile(root, path)
    if (current?.file === original.file) return { ...entry, path, fileId: current.fileId }
  }

  async entries(root: string, owner: string, onlyId?: unknown): Promise<EntryRun[]> {
    const result: EntryRun[] = []
    for (const task of this.tasks.values()) {
      if (onlyId !== undefined && task.info.id !== onlyId) continue
      const entry = await this.visibleEntry(task, root, owner).catch(() => undefined)
      if (!entry) continue
      const { id, tree, state, exitCode, previewPort, endedAt, startedAt } = task.info
      result.push({ id, tree, entry, state, startedAt, ...(root !== this.root && { via: this.root }), ...(endedAt && { endedAt }),
        ...(exitCode !== undefined && { exitCode }), ...(previewPort && { previewPort }) })
    }
    return result
  }

  private async wait(signal: AbortSignal, duration = 20_000) {
    if (signal.aborted || this.closed) return
    await new Promise<void>(resolve => {
      const wake = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', wake)
        this.waiting.delete(wake)
        resolve()
      }
      const timer = setTimeout(wake, duration)
      this.waiting.add(wake)
      signal.addEventListener('abort', wake, { once: true })
    })
  }

  active() {
    return [...this.tasks.values()].filter(({ info }) => !info.endedAt || info.state === 'unknown')
  }

  delegated(sessionId: string, id: unknown) {
    const run = [...this.tasks.values()].find(task => task.info.id === id && this.sessions.get(task) === sessionId)
    if (!run) throw new EngineeringError('missing')
    return run
  }

  async result(sessionId: string, id: unknown, waitMs: unknown, signal: AbortSignal) {
    const deadline = Date.now() + integer(waitMs ?? 0, 0, 15_000)
    let run = this.delegated(sessionId, id)
    while (!run.info.endedAt && !signal.aborted && !this.closed && Date.now() < deadline) {
      await this.wait(signal, deadline - Date.now())
      run = this.delegated(sessionId, id)
    }
    return run
  }

  async start(tree: Checkout, { command, requestId, timeoutMs }: Fields, guard: LaunchGuard, task?: Recipe, sessionId?: string, check?: () => void, trial?: { output: (chunk: string) => void }) {
    if (this.closed) throw new EngineeringError('closed')
    if (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)
      || (command !== null && (typeof command !== 'string' || !command.trim() || command.length > 8192 || command.includes('\0')))) {
      throw new EngineeringError('invalid', 400)
    }
    const timeout = integer(timeoutMs ?? 0, 0, 86_400_000)
    const previous = this.tasks.get(requestId)
    if (previous) {
      const { info } = previous
      if (info.tree !== tree.id || info.command !== command || info.timeoutMs !== timeout) throw new EngineeringError('duplicate')
      return info
    }
    if (this.launched.has(requestId)) throw new EngineeringError('duplicate')
    const recipe = task ?? tree.recipes?.find(r => r.command === command?.trim())
    const record = await prepareCheck(this.root,tree,recipe)
    if (this.closed) throw new EngineeringError('closed')
    check?.()
    if (recipe) guard(tree, recipe)
    if (this.active().length >= 8) throw new EngineeringError('limit')
    if (this.tasks.size >= 32) {
      for (const [key, { info }] of this.tasks) {
        if (info.endedAt && info.state !== 'unknown') { this.tasks.delete(key); break }
      }
    }
    const run = new Run(tree, command, timeout, this.changed, recipe, trial)
    this.launched.add(requestId)
    this.tasks.set(requestId, run)
    if (sessionId) this.sessions.set(run, sessionId)
    if (record) {
      const starting = record(run.info,false,false).catch(() => {})
      const finished = run.finished.then(async () => {
        await starting
        await record(run.info,true,this.manual.has(run))
      }).catch(() => { console.warn('Could not retain check result') })
      this.recording.add(finished)
      void finished.then(() => this.recording.delete(finished))
    }
    void run.finished.then(() => this.events.run(run.info, sessionId))
    this.changed()
    return run.info
  }

  // A long poll may span a directory replacement. Expose only stop controls if identity was lost.
  async snapshot(body: Fields, signal: AbortSignal, restricted = false): Promise<TerminalSnapshot> {
    if (body.version === (restricted ? -1 - this.version : this.version)) await this.wait(signal)
    if (restricted || await projectDirectoryId(this.root).catch(() => null) !== this.owner) {
      return {
        version: -1 - this.version, runs: this.active().map(r => ({ ...r.info, command: null })),
        output: '', cursor: 0, truncated: false,
      }
    }
    const runs = [...this.tasks.values()]
    const active = runs.find(row => row.info.id === body.id)
    const cursor = integer(body.cursor ?? 0, 0, Number.MAX_SAFE_INTEGER)
    return {
      version: this.version, runs: runs.map(r => r.info),
      ...(active?.read(cursor) ?? { output: '', cursor: 0, truncated: false }),
    }
  }

  async dispatch(body: Fields, signal: AbortSignal) {
    if (body.op === 'runs') return this.snapshot(body, signal)
    const record = [...this.tasks].find(([, item]) => item.info.id === body.id)
    if (!record) throw new EngineeringError('missing', 404)
    const [requestId, run] = record
    switch (body.op) {
      case 'selection': return run.selection(body.location)
      case 'preview': return { url: (await run.preview()).url }
      case 'stop':
        await run.stop()
        return run.info
      case 'forget':
        if (!run.info.endedAt || run.info.state === 'unknown') throw new EngineeringError('busy')
        this.tasks.delete(requestId)
        this.changed()
        break
      case 'resize':
        // Geometry notifications may arrive after a short command exits. No input is replayable.
        if (run.info.state !== 'running') return { applied: false }
        run.control({ op: 'resize', cols: integer(body.cols, 2, 500), rows: integer(body.rows, 1, 200) })
        break
      case 'write':
        if (typeof body.text !== 'string' || !body.text || body.text.length > 16_384) throw new EngineeringError('invalid', 400)
        if (!await inputAllowed(this.owner, run.info).catch(() => false)) throw new EngineeringError('stale')
        this.manual.add(run)
        this.sessions.delete(run) // Manual input ends the agent’s access to output.
        run.control({ op: 'write', text: body.text })
        break
      default: throw new EngineeringError('invalid', 400)
    }
    return { ok: true }
  }

  async close() {
    this.closed = true
    clearTimeout(this.notice)
    for (const wake of this.waiting) wake()
    await Promise.all(this.active().map(r => r.stop()))
    await Promise.all(this.recording)
  }
}
