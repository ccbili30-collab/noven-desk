import type { OriginalPage } from 'noven-protocol'
import { glyph } from '../ui/primitives.tsx'
import { Reply } from './Transcript.tsx'
import { words as t } from './words.ts'
import { operation, replyAt } from './operations.ts'

const verbs = new Map([
  ['shell', t.toolRun],
  ['exec_command', t.toolRun],
  ['bash', t.toolRun],
  ['read', t.toolRead],
  ['read_file', t.toolRead],
  ['search', t.toolSearch],
  ['grep', t.toolSearch],
  ['edit', t.toolEdit],
  ['apply_patch', t.toolEdit],
  ['cua_repl/js', t.toolView],
])
const outcomes = new Map([
  ['completed', t.toolDone],
  ['success', t.toolDone],
  ['running', t.toolBusy],
  ['stopped', t.toolStopped],
  ['unverifiable', t.unverifiable],
  ['failed', t.toolFailed],
  ['error', t.toolFailed],
  ['cancelled', t.toolStopped],
  ['canceled', t.toolStopped],
])
function Work({ events }: { events: NonNullable<ReturnType<typeof operation>>[] }) {
  const summary = new Map<string, number>()
  let failures = 0
  const rows = events.map(({ name: text, state }, i) => {
    const label = verbs.get(text.toLowerCase()) || text || t.operation
    summary.set(label, (summary.get(label) ?? 0) + 1)
    const outcome = outcomes.get(state ?? '') ?? state
    if (outcome === t.toolFailed) failures++
    return (
      <li key={i} data-failed={outcome === t.toolFailed || undefined}>
        <span title={text}>{label}</span>
        {outcome}
      </li>
    )
  })
  const title =
    summary.size > 2
      ? events.length + ' ' + t.calls
      : [...summary].map(([label, n]) => label + (n > 1 ? ' × ' + n : '')).join(' · ')
  return (
    <details className="nv-chat-work">
      <summary>
        {glyph('tool', 14)}
        <span>{title}</span>
        {failures > 0 && (
          <span data-failed>
            {failures} {t.toolProblem}
          </span>
        )}
        {glyph('down', 13)}
      </summary>
      <ol>{rows}</ol>
    </details>
  )
}

/** Do not merge requests for approval, failures or text into a folded tool run. */
export function originalRows(page?: OriginalPage) {
  if (!page) return []
  const { entries } = page
  const rows = []
  const keys = new Map<string, number>()
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const identity = e.kind + ':' + e.role + ':' + e.text.slice(0, 120)
    const occurrence = keys.get(identity) ?? 0
    keys.set(identity, occurrence + 1)
    const key = identity + ':' + occurrence
    let event = operation(e)
    if (event) {
      const events = [event]
      while ((event = operation(entries[i + 1]))) {
        events.push(event)
        i++
      }
      rows.push(<Work key={key} events={events} />)
    } else if (e.kind === 'message') {
      const compare = replyAt(page, i)
      if (e.text || e.shortened)
        rows.push(
          <Reply key={key} compareKey={compare ? key : undefined} role={e.role} text={e.text}>
            {e.shortened && <small className="nv-shortened">{t.truncated}</small>}
          </Reply>,
        )
    } else {
      const role = e.kind === 'error' ? 'error' : 'receipt'
      const text = [t.event, e.pending && t.pending, e.text].filter(Boolean).join(' · ')
      rows.push(<Reply key={key} role={role} text={text} />)
    }
  }
  return rows
}
