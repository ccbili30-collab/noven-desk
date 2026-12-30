import type { TerminalRun } from 'noven-protocol'
import { glyph, Button } from '../ui/primitives.tsx'
import { labels as l } from './locales.ts'

export function SourceTarget({
  run,
  direct,
  pending,
}: {
  run: TerminalRun
  pending: boolean
  direct: (text: string) => void
}) {
  const source = run.point
  if (!source || run.state !== 'running') return null
  const place = source.path + ':' + source.line + ':' + source.column
  const describe = [source.component, '<' + source.tag + '>'].filter(Boolean).join(' · ')
  const prompt = [l.scopeNotice + ' ' + run.branch, l.workdir + ' · ' + run.cwd, describe + ' · ' + place, ...source.related].join('\n')
  return (
    <div className="nv-source-target">
      {glyph('aim', 14)}
      <code title={prompt}>{place}</code>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => direct(prompt)}>
        {l.targetAssistant}
      </Button>
    </div>
  )
}
