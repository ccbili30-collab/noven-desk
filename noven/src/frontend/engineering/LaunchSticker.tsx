import { useState } from 'react'
import type { EntryRun, Recipe } from 'noven-protocol'
import { createPortal } from 'react-dom'
import { ActionButton, ActionBar } from '../ui/Actions.tsx'
import { glyph } from '../ui/primitives.tsx'
import { labels as l } from './locales.ts'
import { recipeLabel } from './api.ts'

function shortName(recipe: Pick<Recipe, 'id' | 'label'>) {
  return recipe.id === 'run' && recipe.label ? recipe.label : recipeLabel(recipe)
}

interface Props {
  titleSlot: HTMLElement | null
  items: Recipe[]
  runs: EntryRun[]
  busy: boolean
  edit(): void
  review(task: Recipe): void
  show(run: EntryRun): void
  stop(id: string): void
  preview(id: string): void
}

export function LaunchSticker({ titleSlot, items, runs, busy, edit, review, stop, show, preview }: Props) {
  const [key, choose] = useState('')
  const live = runs.findLast((run) => !run.endedAt || run.state === 'unknown')
  const item = items.find((i) => i.key === key) ?? items[0]
  if (!live && !item) return null
  const last = live ?? runs.findLast((run) => run.entry.key === item?.key && run.entry.stamp === item.stamp)
  const start = !item || item.id === 'run' ? l.startFile : l[item.id]
  const unknown = live?.state === 'unknown'
  const title = unknown ? l.unknown : live ? l.stop : start
  const record = last?.via ? l.openOwner : l.openRun
  const source = <ActionButton action="openSource" className="nv-launch-edit" onClick={edit} />
  const describe = live && live.entry.label !== live.entry.path.split('/').at(-1)
  const problem = last && ['failed', 'timeout', 'unknown', 'starting', 'stopping'].includes(last.state)
  const choices = item && !live && items.length > 1
  return (
    <div className="nv-launch" data-state={last?.state} data-many={items.length > 1 || undefined}>
      {titleSlot ? createPortal(source, titleSlot) : source}
      {(describe || choices) && (
        <div className="nv-launch-info">
          {describe ? (
            <span title={recipeLabel(live.entry)}>{shortName(live.entry)}</span>
          ) : (
            choices && (
              <label>
                <select
                  aria-label={l.choose}
                  disabled={busy}
                  value={item.key}
                  onChange={(e) => choose(e.target.value)}
                >
                  {items.map((row) => (
                    <option key={row.key} value={row.key}>
                      {shortName(row)}
                    </option>
                  ))}
                </select>
                {glyph('down')}
              </label>
            )
          )}
        </div>
      )}
      <ActionBar className="nv-launch-row">
        {unknown ? null : (
          <ActionButton
            action={live ? 'stopFile' : 'runFile'}
            hit={36}
            tone="solid"
            label={title}
            disabled={busy || live?.state === 'stopping'}
            onClick={() => (live ? stop(live.id) : item && review(item))}
          />
        )}
        {live?.previewPort && !unknown ? (
          <ActionButton action="previewRun" hit={32} onClick={() => preview(live.id)} />
        ) : null}
        {last ? (
          <ActionButton
            action={last.state === 'succeeded' ? 'completedRun' : 'openRun'}
            hit={32}
            className="nv-launch-state"
            label={`${record} · ${l[last.state]}`}
            title={unknown ? l.unverified : `${record} · ${l[last.state]}`}
            caption={problem ? l[last.state] : undefined}
            onClick={() => show(last)}
          />
        ) : null}
      </ActionBar>
    </div>
  )
}
