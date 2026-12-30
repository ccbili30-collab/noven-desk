/**
 * [设计意图] 创作者持有对话。每次发送先写下原话，再让指定的助手领取这一次委托。
 * 停止会取消尚未派发的输入和审批。助手更换后只重用可见内容，不重放权限和未完成任务。
 */
import { watch } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolveAppHome, withStorageQueue } from 'noven-ledger'
import { readTranscript, transcriptReference, webReferenceKey, registerIntelligence, type TranscriptEntry, type WorkspaceReference } from 'noven-protocol'
import type { WorkHost } from 'noven-host'
import { authorizeProject, openConversation, saveConversation, modelName, type Conversation, type ProjectKey } from './history/store.ts'
import { createExecutors } from './execute.ts'
import { available, type Provider } from './providers.ts'

interface Submission {
  readonly draftId: string
  readonly provider: Provider
  readonly text: string
  readonly refs: readonly WorkspaceReference[]
  readonly writable: boolean
}

interface Running {
  readonly project: ProjectKey
  readonly stop: AbortController
  readonly queue: Submission[]
  readonly questions: Map<string, { reason: string; decide(ok: boolean): void }>
  readonly receipts: string[]
  readonly used: Map<string, Provider>
  readonly agent: string
  current: Conversation
  raw: string
  refs: readonly WorkspaceReference[]
  text: string
  reportedModel?: string
  activity: string
  done: Promise<void>
}

function append(current: Conversation, role: TranscriptEntry['role'], text: string, references?: TranscriptEntry['references']): Conversation {
  const seq = current.through + 1
  const entry: TranscriptEntry = { seq, text, time: Date.now(), role, attachments: [], ...(references?.length && { references }) }
  return { ...current, entries: [...current.entries, entry], through: seq }
}

function begin(project: ProjectKey, sessionId: string, text: string): Conversation {
  return {
    version: 1, projectId: project.id, directoryId: project.directoryId,
    sessionId, entries: [], through: -1, title: text.trim().slice(0, 42),
    createdAt: Date.now(), incomplete: false,
  }
}

function same(a: ProjectKey, b: ProjectKey) {
  return a.root === b.root && a.id === b.id && a.directoryId === b.directoryId
}

export function conversations(ctx: WorkHost, changed: () => void) {
  const active = new Map<string, Running>()
  const known = new Map<string, ProjectKey>()
  const executors = createExecutors(ctx)
  let accepting = true
  const changing = new Set<string>()
  const monitor = watch(resolveAppHome(), { persistent: false }, (_event, name) => {
    if (name && name !== 'agents.json') return
    const jobs = [...active.values()]
    void available().then(current => {
      for (const job of jobs) {
        if ([...job.used.values()].some(prior => !current.some(item => equal(item, prior)))) job.stop.abort()
      }
    }).catch(() => { for (const job of jobs) job.stop.abort() }).finally(changed)
  })
  monitor.on('error', () => { for (const job of active.values()) job.stop.abort() })
  const equal = (a: Provider, b: Provider) => JSON.stringify(a) === JSON.stringify(b)
  let detach: (() => void) | undefined
  const report = (job: Running, text: string) => {
    if (job.receipts.at(-1) !== text && job.receipts.length < 128) {
      job.receipts.push(text.slice(0, 2048))
      changed()
    }
  }

  const remember = (project: ProjectKey, id: string) => {
    const previous = known.get(id)
    if (previous && !same(previous, project)) throw new Error('会话的原项目发生了变化。')
    known.set(id, project)
    detach ??= registerIntelligence(ctx.root, {
      version: 1, ready: true, features: ['approval', 'subagents', 'tools', 'references'],
      get taskState() {
        return { activeTasks: !!active.size || executors.busy, scheduledTasks: false, sessionIds: [...active.keys()] }
      },
      async projectOf(sessionId) {
        const owner = known.get(sessionId)
        if (!owner) return
        const current = await authorizeProject(ctx, owner.root).catch(() => undefined)
        return current && same(current, owner) ? owner.root : undefined
      },
      async transcript(sessionId) {
        const owner = known.get(sessionId)
        if (!owner || !await this.projectOf(sessionId)) return
        const value = await openConversation(owner, sessionId)
        return value && readTranscript(value.conversation)
      },
      submitted(id) {
        const job = active.get(id)
        if (job) return { refs: job.refs, fresh: true }
      },
      report(id, text) { const job = active.get(id); if (job) report(job, text) },
    })
  }
  function lookup(project: ProjectKey, id: string) {
    const job = active.get(id)
    if (job && !same(job.project, project)) throw new Error('该请求不属于当前项目。')
    return job
  }

  function question(job: Running, reason: string, lifetime: AbortSignal): Promise<boolean> {
    const signal = AbortSignal.any([lifetime, job.stop.signal, AbortSignal.timeout(285_000)])
    if (signal.aborted) return Promise.resolve(false)
    return new Promise(resolve => {
      const id = randomUUID()
      const cancel = () => decide(false)
      function decide(ok: boolean) {
        signal.removeEventListener('abort', cancel)
        job.questions.delete(id)
        changed()
        resolve(ok && !signal.aborted)
      }
      job.questions.set(id, { reason, decide })
      signal.addEventListener('abort', cancel, { once: true })
      changed()
    })
  }

  async function receive(current: Conversation, input: Submission): Promise<Conversation> {
    const references = await Promise.all(input.refs.map(async ref =>
      transcriptReference(ref.url ? { ...ref, webKey: await webReferenceKey(ref.url) } : ref)))
    const drafts = current.drafts?.filter(item => item.id !== input.draftId) ?? []
    const { reportedModel: _last, ...prior } = current
    return { ...append(prior, 'user', input.text, references), agent: input.provider.id, incomplete: true, drafts }
  }

  async function drive(job: Running, first: Submission) {
    const { project, stop: { signal } } = job
    const { sessionId } = job.current
    let next: Submission | undefined = first
    const verify = async () => {
      signal.throwIfAborted()
      const current = await available()
      if ([...job.used.values()].some(prior => changing.has(prior.id) || !current.some(item => equal(item, prior)))) {
        job.stop.abort()
        signal.throwIfAborted()
      }
      if (!same(project, await authorizeProject(ctx, project.root))) throw new Error('项目已移出或被替换。')
      signal.throwIfAborted()
    }
    while (next) {
      const input: Submission = next
      job.text = ''
      delete job.reportedModel
      job.activity = ''
      job.refs = input.refs
      job.receipts.length = 0
      job.used.clear()
      job.used.set(input.provider.id, input.provider)
      changed()
      let answer = ''
      let failure = ''
      const unsaved = new Set<string>()
      try {
        await verify()
        answer = await executors.run({
          conversation: job.current, root: project.root, provider: input.provider, signal,
          refs: input.refs, writable: input.writable, verify,
          async bind(provider) {
            job.used.set(provider.id, provider)
            if (changing.has(provider.id) || !(await available()).some(p => equal(provider, p))) throw new Error('助手配置已变更。')
            signal.throwIfAborted()
          },
          ask: (reason, lifetime) => question(job, reason, lifetime),
          progress(text) { job.text = text; changed() },
          model(name) {
            const id = modelName(name)
            if (id && id !== job.reportedModel) { job.reportedModel = id; changed() }
          },
          activity(line) { job.activity = line.slice(0, 320); changed() },
          report: text => report(job, text),
          unsaved(reason) { if (unsaved.size < 32) unsaved.add(reason.slice(0, 1024)) },
        })
        await verify()
      } catch (error) {
        failure = signal.aborted ? '已停止。' : error instanceof Error ? error.message : '助手未完成本次请求。'
      }
      await withStorageQueue('conversation:' + sessionId, async () => {
        let value = job.current
        for (const text of job.receipts) value = append(value, 'receipt', text)
        if (failure || signal.aborted) {
          value = append(value, 'receipt', (failure || '已停止。') + (job.queue.length ? ' 排队中的消息保留为草稿。' : ''))
          job.queue.length = 0
        } else {
          value = { ...append(value, 'assistant', answer), incomplete: false,
            ...(job.reportedModel && { reportedModel:job.reportedModel }) }
        }
        // Preserve useful prose while keeping the host's verified outcome last, including at handoff.
        for (const reason of unsaved) value = append(value, 'receipt', '未保存 · ' + reason)
        next = job.queue.shift()
        if (next) value = await receive(value, next)
        job.raw = await saveConversation(project, value, job.raw)
        job.current = value
        job.text = ''
        if (!next) active.delete(sessionId)
      })
      changed()
    }
  }

  const notices = new Map<string, string>()
  async function submit(project: ProjectKey, id: string | undefined, input: Omit<Submission, 'provider' | 'draftId'> & { agent: string; draftId?: string | undefined }) {
    const sessionId = id ?? randomUUID()
    return withStorageQueue('conversation:' + sessionId, async () => {
      const provider = (await available()).find(p => p.id === input.agent)
      if (!provider) throw new Error('所选助手没有接入或已停用。')
      const submission = { ...input, provider, draftId: input.draftId ?? randomUUID() }
      const stored = id ? await openConversation(project, id) : undefined
      if (id && !stored) throw new Error('会话不存在。')
      if (stored?.conversation.archived) throw new Error('请先恢复已归档的对话。')
      if (!accepting || changing.has(input.agent)) throw new Error('正在停止助手。')
      const other = lookup(project, sessionId)
      if (other) {
        if (other.stop.signal.aborted || other.agent !== input.agent) throw new Error('请先停止当前助手。')
        if (other.queue.length >= 16) throw new Error('排队中的消息过多。')
        const drafts = [...(other.current.drafts ?? []).filter(d => d.id !== submission.draftId),
          { id: submission.draftId, text: input.text,
            ...(input.refs.some(ref=>ref.path||ref.room||ref.stickerId||ref.url)&&{referenced:true}) }]
        const current = { ...other.current, drafts }
        other.raw = await saveConversation(project, current, other.raw, () => other.stop.signal.throwIfAborted())
        other.current = current
        other.queue.push(submission)
        changed()
        return sessionId
      }
      const value = stored?.conversation ?? begin(project, sessionId, input.text)
      remember(project, sessionId)
      notices.delete(sessionId)
      const current = await receive(value, submission)
      const raw = await saveConversation(project, current, stored?.raw ?? null, () => {
        if (!accepting || changing.has(input.agent)) throw new Error('助手正在停止。')
      })
      const job: Running = {
        current, raw, project, stop: new AbortController(), queue: [], agent: provider.id,
        refs: [], used: new Map([[provider.id, provider]]), questions: new Map(), receipts: [], text: '', activity:'', done: Promise.resolve(),
      }
      active.set(sessionId, job)
      job.done = drive(job, submission).catch(error => {
        if (!job.stop.signal.aborted) {
          notices.set(sessionId, '会话发生冲突或无法保存，请核对原记录。')
          console.error('保存会话失败', error)
        }
      }).finally(() => {
        if (active.get(sessionId) === job) active.delete(sessionId)
        for (const pending of job.questions.values()) pending.decide(false)
        changed()
      })
      return sessionId
    })
  }
  async function stop(job: Running) {
    job.stop.abort()
    await job.done
  }
  async function drain() {
    accepting = false
    await Promise.all([...active.values()].map(stop))
  }

  return {
    submit,
    activity(project?:ProjectKey) {
      return [...active.values()].filter(job=>!project || same(job.project,project))
        .map(job=>({id:job.current.sessionId, title:job.current.title, waiting:job.questions.size}))
    },
    async read(project: ProjectKey, id: string) {
      const job = lookup(project, id)
      const stored = await openConversation(project, id)
      if (stored) remember(project, id)
      return {
        current: stored?.conversation, problem: notices.get(id),
        running: job && {
          agent: job.agent, text: job.text, queued: job.queue.length,
          ...(job.reportedModel && { reportedModel:job.reportedModel }),
          queuedText: job.queue.map(entry=>entry.text.slice(0,180)),
          receipts: [...job.receipts], activity: job.activity,
          questions: [...job.questions].map(([id, question]) => ({ id, reason: question.reason })),
        },
      }
    },
    decide(project: ProjectKey, id: string, question: string, allowed: boolean) {
      const pending = lookup(project, id)?.questions.get(question)
      if (!pending) throw new Error('这次申请已经结束。')
      pending.decide(allowed)
    },
    async cancel(project: ProjectKey, id: string) {
      const job = lookup(project, id)
      if (job) await stop(job)
    },
    async archive(project: ProjectKey, id: string, archived: boolean) {
      await withStorageQueue('conversation:' + id, async () => {
        if (lookup(project, id)) throw new Error('请先停止运行中的对话。')
        const stored = await openConversation(project, id)
        if (!stored) throw new Error('会话不存在。')
        const { pin: _pin, ...current } = stored.conversation
        await saveConversation(project, { ...current, archived }, stored.raw)
        changed()
      })
    },
    async reconfigure(id: string, change: () => Promise<unknown>) {
      changing.add(id)
      try {
        await Promise.all([...active.values()].filter(job => job.used.has(id)).map(stop))
        await change()
      } finally { changing.delete(id); changed() }
    },
    async close() {
      monitor.close()
      await drain()
      await executors.close()
      detach?.()
    },
  }
}
