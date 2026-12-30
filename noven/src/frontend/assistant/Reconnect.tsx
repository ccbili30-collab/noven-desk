import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LinkedChat, OriginalChoice } from 'noven-protocol'
import { Button } from '../ui/primitives.tsx'
import { agentLabel, choiceLabel } from './Library.tsx'
import { request } from './api.ts'
import { words as t } from './words.ts'

interface Props {
  root: string
  saved: LinkedChat
  current: LinkedChat
  onLink(links: LinkedChat[], id: string): void
  refresh(): void
}

/** A host can move work to a new chat and reuse the previous title. Never infer
 * the user's destination from a title, timestamp or working state. */
export function Reconnect({ root, saved, current, onLink, refresh }: Props) {
  const [matches, setMatches] = useState<OriginalChoice[]>([])
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const visible = useRef(false)
  useLayoutEffect(() => {
    visible.current = true
    return () => { visible.current = false }
  }, [])
  const { directory, workspace, id } = saved
  const [revision, retry] = useState(0)
  useEffect(() => {
    const query = new AbortController()
    request<{ rows: OriginalChoice[] }>('originalList', { root, relatedTo: id }, query.signal)
      .then(({ rows }) => {
        if (query.signal.aborted) return
        setMatches(rows.sort((a,b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)))
      })
      .catch(e => { if (!query.signal.aborted) setProblem(e.message) })
    return () => query.abort()
  }, [root, id, revision])

  async function choose(chat: LinkedChat) {
    if (saving) return
    setSaving(true)
    try {
      const links = await request<LinkedChat[]>('originalLink', {
        root, id:chat.id, directory, workspace, agent:chat.agent,
      })
      if (visible.current) onLink(links, chat.id)
    } catch (e) {
      if (visible.current) setProblem((e as Error).message)
    } finally {
      if (visible.current) setSaving(false)
    }
  }

  return <section className="nv-reconnect">
    <div>
      <span>{t.nowReadOnly}</span>
      <Button size="sm" variant="outline" disabled={saving} onClick={() => void choose(current)}>
        {t.acceptAgent} {agentLabel(current.agent)}
      </Button>
    </div>
    {problem && <div role="alert">
      {problem}
      <Button size="sm" onClick={() => { setProblem(''); retry(n => n + 1); refresh() }}>{t.refresh}</Button>
    </div>}
    {!!matches.length && <>
      <small>{t.sameTitle} · {saved.title} · {agentLabel(saved.agent)}</small>
      {matches.map(item => <Button key={item.id} variant="plain" disabled={saving} title={item.preview || item.id}
        onClick={() => void choose(item)}>
        <span>{choiceLabel(item)}{item.state === 'working' && ' · ' + t.inProgress}
          {item.preview && <small>{item.preview}</small>}
        </span>
        <bdi>{t.openLinked}</bdi>
      </Button>)}
    </>}
  </section>
}
