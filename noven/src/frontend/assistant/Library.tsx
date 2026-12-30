import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Address } from './inbox.ts'
import type { ConversationView, LinkedChat, OriginalChoice, ProjectInbox } from 'noven-protocol'
import { glyph, Button, Input } from '../ui/primitives.tsx'
import { ChatFrame, type Navigation } from './ChatFrame.tsx'
import { useIssues } from './useIssues.ts'
import { request } from './api.ts'
import { words as t } from './words.ts'
import './library.css'

export const location = (chat: LinkedChat) => chat.directory || chat.workspace || t.unknown
export function agentLabel(agent: string) {
  if (agent?.toLowerCase() === 'codex') return 'Codex'
  return agent?.toLowerCase() === 'antigravity' ? 'Antigravity' : agent || t.host
}

export function choiceLabel(row: OriginalChoice) {
  const date = row.updatedAt ? new Date(row.updatedAt).toLocaleString(document.documentElement.lang,
    { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }) : ''
  return [date, row.id.slice(0, 6)].filter(Boolean).join(' · ')
}

interface LibraryProps {
  root: string
  navigation: Navigation
  tasks: ProjectInbox['tasks']
  links: LinkedChat[]
  active: Address
  update(links: LinkedChat[]): void
  select(address: Address): void
  back(): void
  discover: boolean
}

const includes = (query: string, ...parts: string[]) =>
  parts.join(' ').toLowerCase().includes(query.trim().toLowerCase())

/** The history includes linked chats as peers. Discovering other workspaces is a separate, deliberate action. */
export function Library({ root, navigation, links, tasks, active, update, select, back, discover }: LibraryProps) {
  const [local, setLocal] = useState<ConversationView>({ rows: [] })
  const [rows, setRows] = useState<LinkedChat[]>([])
  const [other, setOther] = useState(false)
  const [query, search] = useState('')
  const [choice, choose] = useState<LinkedChat>()
  const [archive, archived] = useState(false)
  const [saving, save] = useState(false)
  const [loading, load] = useState(true)
  const { issues, finish } = useIssues()
  const [limited, setLimited] = useState(false)
  const note = limited || issues.length > 0
  const [revision, refresh] = useState(0)
  const visible = useRef(true)
  useLayoutEffect(() => {
    visible.current = true
    return () => {
      visible.current = false
    }
  }, [])
  const reload = () => refresh((n) => n + 1)
  useEffect(() => {
    const controller = new AbortController()
    load(true)
    setRows([])
    async function read() {
      try {
        if (discover) {
          const data = await request<{ rows: LinkedChat[]; limited: boolean }>(
            'originalList',
            { root, other },
            controller.signal,
          )
          if (!controller.signal.aborted) {
            setRows(data.rows)
            setLimited(data.limited)
            finish('read')
          }
        } else {
          const state = await request<ConversationView>('read', { root }, controller.signal)
          if (!controller.signal.aborted) {
            setLocal(state)
            finish('read')
          }
        }
      } catch (e) {
        if (!controller.signal.aborted) finish('read',e)
      } finally {
        if (!controller.signal.aborted) load(false)
      }
    }
    void read()
    return () => controller.abort()
  }, [root, other, revision, discover, finish])

  async function act(op:'link'|'lookup'|'archive',task: () => Promise<void>) {
    if (saving) return
    save(true)
    try {
      await task()
      finish(op)
    } catch (e) {
      finish(op,e)
    } finally {
      save(false)
    }
  }
  async function link(chat: LinkedChat, remove: boolean) {
    const items = await request<LinkedChat[]>(remove ? 'originalRemove' : 'originalLink', {
      root,
      id: chat.id,
      workspace: chat.workspace,
      directory: chat.directory,
      agent: chat.agent,
    })
    // The inbox receives link changes after this view closes. A late reply
    // must not redirect the conversation the author has since switched to.
    if (!visible.current) return
    update(items)
    choose(undefined)
    if (!remove) select({ kind: 'linked', id: chat.id })
  }
  const match = (r: LinkedChat) => includes(query, r.title, r.directory, r.workspace, r.id, r.agent)
  const saved = links.filter(match)
  const available = rows.filter((r) => match(r) && !links.some((l) => l.id === r.id))
  const records = local.rows.filter((r) => !!r.archived === archive && includes(query, r.title, r.agent ?? ''))
  function item(r: OriginalChoice, linked: boolean) {
    const duplicate = (linked ? saved : available).some(row => row.title === r.title && r.id !== row.id)
    return (
      <div key={r.id} className="nv-chat-row">
        <Button variant="plain"
          className="nv-conversation"
          disabled={saving}
          title={location(r)}
          aria-current={active.kind === 'linked' && active.id === r.id}
          onClick={() => (linked ? select({ kind: 'linked', id: r.id }) : choose(r))}
        >
          {glyph('branch', 16)}
          <span>
            <strong title={r.title}>{r.title}</strong>
            <small title={location(r) + ' · ' + r.id}>
              {duplicate && choiceLabel(r) + ' · '}{agentLabel(r.agent)} · {r.directory === root ? t.here : location(r)}
            </small>
            {duplicate && r.preview && <small>{r.preview}</small>}
          </span>
        </Button>
        {linked && (
          <Button size="sm" disabled={saving} onClick={() => choose(r)}>
            {t.unlink}
          </Button>
        )}
      </div>
    )
  }
  function recent(id: string, time: number) {
    const task = tasks.find((item) => item.id === id)
    return task
      ? task.waiting
        ? t.waitingApproval
        : t.waiting
      : new Date(time).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' })
  }
  const remove = !!choice && links.some((row) => row.id === choice.id)
  const placeholder = discover ? t.search : t.searchAll
  return (
    <ChatFrame
      navigation={navigation}
      title={discover ? t.originals : archive ? t.archived : t.history}
      back={() => (choice ? choose(undefined) : archive ? archived(false) : back())}
      refresh={reload}
      issues={issues}
    >
      <div className="nv-chat-list nv-originals">
        {choice ? (
          <section className="nv-link-card">
            <h3>{choice.title}</h3>
            <small>
              {agentLabel(choice.agent)} · {choice.workspace} · {choice.id.slice(0, 6)}
            </small>
            <p>{t.location}</p>
            <code dir="auto">{choice.directory || t.notProvided}</code>
            <p>
              {remove ? (
                t.unlinkHint
              ) : (
                <>
                  {choice.directory && choice.directory !== root && t.cross}
                  {t.rights}
                </>
              )}
            </p>
            <div>
              <Button disabled={saving} onClick={() => choose(undefined)}>
                {t.cancel}
              </Button>
              <Button
                disabled={saving}
                variant={remove ? 'outline' : 'accent'}
                onClick={() => void act('link',() => link(choice, remove))}
              >
                {remove ? t.unlink : t.link}
              </Button>
            </div>
          </section>
        ) : (
          <>
            <Input
              type="search"
              icon={glyph('search', 16)}
              placeholder={placeholder}
              aria-label={placeholder}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {discover ? (
              <>
                <div className="nv-scope">
                  {[false, true].map((v) => (
                    <Button
                      key={String(v)}
                      size="sm"
                      aria-pressed={other === v}
                      disabled={saving}
                      onClick={() => setOther(v)}
                    >
                      {v ? t.other : t.here}
                    </Button>
                  ))}
                </div>
                {available.map((r) => item(r, false))}
                {!loading && !available.length && !note && <p>{other ? t.none : t.tryOther}</p>}
                {/^(orca_session_id:)?[\da-f-]{36}$/i.test(query.trim()) && (
                  <Button
                    disabled={saving}
                    onClick={() =>
                      void act('lookup',async () => {
                        choose(await request<LinkedChat>('originalFind', { root, id: query.trim() }))
                      })
                    }
                  >
                    {t.findId}
                  </Button>
                )}
              </>
            ) : (
              <>
                {!archive && (
                  <>
                    <div className="nv-chat-shortcuts">
                      <Button size="sm" onClick={navigation.create}>
                        {glyph('plus', 15)}
                        {t.add}
                      </Button>
                      <Button size="sm" onClick={navigation.discover}>
                        {glyph('branch', 15)}
                        {t.originals}
                      </Button>
                    </div>
                    {saved.length > 0 && <h4>{t.linked}</h4>}
                    {saved.map((r) => item(r, true))}
                  </>
                )}
                {records.length > 0 && <h4>{archive ? t.archived : t.recent}</h4>}
                {records.map((row) => (
                  <div key={row.id} className="nv-chat-row">
                    <Button variant="plain"
                      className="nv-conversation"
                      disabled={saving}
                      aria-current={active.kind === 'local' && active.id === row.id}
                      onClick={() => select({ kind: 'local', id: row.id })}
                    >
                      {row.pin !== undefined ? glyph('pin', 16) : glyph('chat', 16)}
                      <span>
                        <strong>{row.title}</strong>
                        <small>{recent(row.id, row.time)}</small>
                      </span>
                    </Button>
                    <Button
                      size="sm"
                      disabled={saving}
                      onClick={() =>
                        void act('archive',async () => {
                          await request('archive', { root, sessionId: row.id, archived: !row.archived })
                          reload()
                        })
                      }
                    >
                      {row.archived ? t.restore : t.archive}
                    </Button>
                  </div>
                ))}
                {!loading && !records.length && (archive || !saved.length) && !note && (
                  <p>{query ? t.none : archive ? t.noArchive : t.noHistory}</p>
                )}
                {!archive && (
                  <Button size="sm" onClick={() => archived(true)}>
                    {t.archived}
                    {glyph('down', 13)}
                  </Button>
                )}
              </>
            )}
            {loading && <p>{t.fetching}</p>}
          </>
        )}
        {limited && <p role="status">{t.partial}</p>}
      </div>
    </ChatFrame>
  )
}
