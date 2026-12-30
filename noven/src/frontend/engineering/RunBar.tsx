import { ActionButton } from '../ui/Actions.tsx'
import type { TerminalRun } from 'noven-protocol'
import { Button } from '../ui/primitives.tsx'
import { labels as l } from './locales.ts'

export function RunBar({ runs, current, pending, select, action }: {
  runs: TerminalRun[]
  current: TerminalRun
  pending: boolean
  select: (id: string) => void
  action: (op: 'retry' | 'forget' | 'stop' | 'preview') => void
}) {
  const { state, pid, exitCode, signal, command, endedAt } = current
  const detail = [l[state], pid && l.pid + ' ' + pid, new Date(current.startedAt).toLocaleTimeString()].filter(Boolean).join(' · ')
  return <>
    <div className="nv-engine-runs">
      <select value={current.id} aria-label={l.records} title={command || l.terminal} onChange={e => select(e.target.value)}>
        {runs.map((run, index) => <option key={run.id} value={run.id}>
          {index + 1} · {run.command || l.terminal}{run.id !== current.id && ' · ' + l[run.state]}
        </option>)}
      </select>
      <span data-state={state} title={detail}>{l[state]}</span>
      {pid && <small className="nv-engine-pid" title={detail}>{l.pid} {pid}</small>}
      {signal && <small>{l.signal} {signal}</small>}
      {exitCode !== undefined && <small>{l.exitCode} {exitCode}</small>}
      {current.previewPort && <Button size="sm" variant="accent" disabled={pending}
        aria-label={l.launch} onClick={() => action('preview')}>{l.launch} · {current.previewPort}</Button>}
      {!endedAt && <ActionButton action="stopFile" disabled={state === 'stopping'} onClick={() => action('stop')}/>}
      {!!endedAt && state !== 'unknown' && <>
        {command && <ActionButton action="retryRun" disabled={pending} onClick={() => action('retry')}/>}
        <ActionButton action="closeRun" disabled={pending} onClick={() => action('forget')}/>
      </>}
    </div>
    {current.issue && <small role="alert">{l.problem[current.issue]}</small>}
    {state === 'unknown' && <small role="alert">{l.unverified}</small>}
  </>
}
