import { useContext, useEffect, useMemo, useState } from 'react'
import type { Checkout, EngineeringCatalog, EngineeringEvent } from 'noven-protocol'
import { glyph, Button, Modal } from '../ui/primitives.tsx'
import { client } from './api.ts'
import { DeskActivity } from './desk-context.ts'
import { labels as l, message } from './locales.ts'
import './events.css'

type Activity = { items: EngineeringEvent[]; limited: boolean }
type Props = { root: string; sessionId?: string; trees?: Checkout[]; close(): void }
const t = l.event
const states = {
  ...t,
  succeeded: l.succeeded,
  failed: l.failed,
  stopped: l.stopped,
  unknown: l.unknown,
  timeout: l.timeout,
}
const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

function Observation({ item, trees }: { item: EngineeringEvent; trees: Checkout[] | undefined }) {
  const { at, state, actor, action, path, to, line, exitCode } = item
  const tree = trees?.find((checkout) => checkout.id === item.tree)
  const branch = tree?.kind === 'project' ? l.main : tree?.branch || tree?.path
  return (
    <li data-outcome={state}>
      <time title={new Date(at).toLocaleString()} dateTime={new Date(at).toISOString()}>
        {clock.format(at)}
      </time>
      <span>{t[actor]}</span>
      <div>
        <b>{t[action]}</b>
        {item.tree && trees && <span title={tree?.path}>{branch || t.unavailable}</span>}
        {path && (
          <bdi dir="ltr">
            {path}
            {line && ' · ' + t.line + ' ' + line}
            {to && ' → ' + to}
          </bdi>
        )}
      </div>
      <div className="nv-outcome">
        {states[state]}
        {exitCode !== undefined && (
          <small>
            {l.exitCode} {exitCode}
          </small>
        )}
      </div>
    </li>
  )
}

/** The host filters by conversation before returning any rows. Display one result
 * per action and listen for new receipts only while this dialog is open. */
export function EventLog({ root, sessionId, trees, close }: Props) {
  const cursor = useContext(DeskActivity)?.eventCursor
  const api = useMemo(() => client(root), [root])
  const [page, show] = useState<Activity>()
  const [error, fail] = useState('')
  const [reload, refresh] = useState(0)
  const [catalog, update] = useState<Checkout[]>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api<Activity>({ op: 'events', ...(sessionId && { sessionId }) }, signal).then(
      (result) => {
        if (signal.aborted) return
        const latest = new Map<string, EngineeringEvent>()
        for (const item of result.items) latest.set(item.id, item)
        show({ limited: result.limited, items: [...latest.values()].sort((a, b) => b.seq - a.seq) })
        fail('')
      },
      (reason) => {
        if (!signal.aborted) fail(message(reason))
      },
    )
    return () => controller.abort()
  }, [api, sessionId, cursor, reload])
  const named = trees ?? catalog
  const needsNames = !trees && page?.items.some((item) => item.tree && !catalog?.some((tree) => tree.id === item.tree))
  useEffect(() => {
    if (!needsNames) return
    const controller = new AbortController()
    void api<EngineeringCatalog>({ op: 'catalog' }, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) update(result.trees)
      },
      () => {
        /* The recorded action remains readable if its checkout is gone. */
        if (!controller.signal.aborted) update([])
      },
    )
    return () => controller.abort()
  }, [api, needsNames, reload])
  return (
    <Modal
      open
      title={sessionId ? t.thread : t.title}
      closeLabel={l.dismiss}
      onClose={close}
      className="nv-engine-events"
    >
      <div className="nv-event-lead">
        <span>
          {sessionId ? t.conversation : t.project}
          {page?.limited && ' · ' + t.limited}
        </span>
        <Button size="sm" aria-label={l.refresh} title={l.refresh} onClick={() => refresh((value) => value + 1)}>
          {glyph('retry', 14)}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!error && !page?.items.length && (
        <p role="status">{!page ? t.loading : !sessionId ? t.empty : page.limited ? t.none : t.blank}</p>
      )}
      {!!page?.items.length && (
        <ol>
          {page.items.map((item) => (
            <Observation key={item.id} item={item} trees={named} />
          ))}
        </ol>
      )}
    </Modal>
  )
}
