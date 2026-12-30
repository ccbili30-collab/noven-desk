import { useEffect, useState } from 'react'
import type { AssistantChoice } from 'noven-protocol'
import { Button } from '../ui/primitives.tsx'
import { request, type Choices } from './api.ts'
import { words as t } from './words.ts'

export function Manager({ desktop, update }: { desktop: boolean; update(value: AssistantChoice[]): void }) {
  const [rows, setRows] = useState<AssistantChoice[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function manage(action: string, agent?: string) {
    setError('')
    setBusy(true)
    try {
      const { providers } = await request<Choices>(action, { agent })
      setRows(providers)
      update(providers)
    } catch (failure) { setError(String((failure as Error).message)) }
    finally { setBusy(false) }
  }
  useEffect(() => { void manage('list') }, [])
  return <section className="nv-agents" aria-label={t.status}>
    <p>{t.about}</p>
    {rows.map(row => <div key={row.id} className="nv-agent-row">
      <div>
        <strong>{row.title}</strong>
        <small>{row.kind === 'text' ? t.text : t.tools} · {row.installed
          ? !row.usable ? t.offline : row.disabled ? t.inactive : t.ready
          : row.usable ? t.detected : t.missing}</small>
      </div>
      {row.installed ? <>
        <Button size="sm" disabled={busy} onClick={() => void manage('remove', row.id)}>{t.remove}</Button>
        <Button size="sm" variant="outline" disabled={busy || !row.usable} onClick={() => void manage(row.disabled ? 'enable' : 'disable', row.id)}>
          {row.disabled ? t.enable : t.disable}
        </Button>
      </> : row.usable
        ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void manage('install', row.id)}>{t.connect}</Button>
        : desktop && <Button size="sm" disabled={busy} onClick={() => void manage('browse', row.id)}>{t.chooseFile}</Button>}
    </div>)}
    {desktop && <Button disabled={busy} onClick={() => void manage('manifest')}>{t.import}</Button>}
    {error && <p role="alert">{error}</p>}
  </section>
}
