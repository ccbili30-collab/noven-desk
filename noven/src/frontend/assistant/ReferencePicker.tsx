import { useContext, useEffect, useLayoutEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { workspaceIndex, type WorkspaceEntry } from 'noven-ledger/workspace-model'
import { observeComposition } from '../../controls/keyboard-composition.ts'
import { referencedRows, droppedReferences } from './reference-source.ts'
import { spatialPhysics } from '../canvas/spatial-physics.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { fileGlyphFor } from '../ui/fileGlyph.tsx'
import { notifyUndo } from '../ui/interact.tsx'
import { Button, glyph } from '../ui/primitives.tsx'
import { entryCaption, entryHint } from '../ui/entry-locales.ts'
import { attach } from './draft-address.ts'
import type { ThreadProps } from './Panel.tsx'
import { ThreadActions } from './ChatFrame.tsx'
import { words as t } from './words.ts'

export type DraftContext = Pick<ThreadProps, 'desk' | 'root' | 'refs' | 'pin' | 'caret'>

export function addFiles(context: DraftContext, rows: readonly Pick<WorkspaceEntry, 'path' | 'fileId'>[]) {
  const refs = referencedRows(context.desk, context.root, rows)
  if (!refs.length) return false
  context.pin((existing) => attach(existing, ...refs))
  return true
}

export function useReferenceDrop(element: RefObject<HTMLElement>, context: DraftContext, enabled: boolean) {
  const { revealDraft } = useContext(ThreadActions)
  const latest = useRef(context)
  useLayoutEffect(() => {
    latest.current = context
  })
  useEffect(() => {
    const composer = element.current
    const panel = composer?.closest<HTMLElement>('.nv-chat')
    if (!composer || !panel || !enabled) return
    return spatialPhysics.registerDropZone({
      id: 'draft',
      kind: 'composer-spoke',
      fieldRadius: 0,
      inhaleMargin: 0,
      visibleAt: (x, y) => panel.contains(document.elementFromPoint(x, y)),
      getRect: () => panel.getBoundingClientRect(),
      accepts: (entity) =>
        entity.root === context.root &&
        !!(
          entity.entries?.length ||
          (entity.fileId && (entity.path || entity.filePath || entity.folderPath)) ||
          (entity.stickerId && (entity.url || entity.isPortal))
        ),
      onFieldUpdate(_, hit) {
        composer.toggleAttribute('data-referencing', !!hit?.inside)
        panel.toggleAttribute('data-drop-target', !!hit?.inside)
        if (hit?.inside) return t.dropReference
      },
      onDrop(entity) {
        const { desk, root, pin } = latest.current
        const refs = droppedReferences(desk, root, entity)
        if (!refs.length) {
          notifyUndo({ text: t.invalid })
          return false
        }
        pin(existing => attach(existing, ...refs))
        revealDraft()
        return true
      },
    })
  }, [element, context.root, context.pin, enabled, revealDraft])
}

export function referenceRows(entries:readonly WorkspaceEntry[],query:string) {
  const needle=query.trim().toLocaleLowerCase()
  const rows:WorkspaceEntry[]=[]
  for (const row of entries) {
    if(!row.fileId || row.hidden) continue
    if(needle && !row.path.toLocaleLowerCase().includes(needle) && !entryCaption(row).toLocaleLowerCase().includes(needle)) continue
    rows.push(row)
    if(rows.length===60) break
  }
  return rows
}

export function ReferenceOptions({rows,active,id,focus,choose}:{
  rows:WorkspaceEntry[]; active:number; id:string; focus(i:number):void; choose(row:WorkspaceEntry):void
}) {
  useLayoutEffect(() => {
    document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, id, rows[active]?.path])
  return (
      <div role="listbox" id={id} aria-label={t.referenceSearch}>
        {!rows.length && <small>{t.noFiles}</small>}
        {rows.map((row, i) => (
          <Button
            variant="plain"
            role="option"
            tabIndex={-1}
            key={row.path}
            aria-selected={active === i}
            id={id + '-' + i}
            title={row.path}
            onMouseDown={e=>e.preventDefault()} onPointerMove={() => focus(i)}
            onClick={() => choose(row)}
          >
            {row.dir ? glyph('folder') : fileGlyphFor(row.path)}
            <span>{entryHint(row) ? entryHint(row)+' · ' : ''}{row.path}</span>
          </Button>
        ))}
      </div>

  )
}

function Picker({ context, close }: { context: DraftContext; close(restore?: boolean): void }) {
  const { desk } = context
  const tree = desk.tree.hooks.tree
  const snapshot = useSyncExternalStore(tree.subscribe, tree.getSnapshot)
  const [query, search] = useState('')
  const [index, focus] = useState(0)
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const guard = useRef<ReturnType<typeof observeComposition>>()
  useEffect(() => {
    const watcher = observeComposition(document)
    guard.current = watcher
    return () => watcher.dispose()
  }, [])
  const entries = snapshot?.scope === context.root ? workspaceIndex(snapshot).visible : []
  const rows = referenceRows(entries, query)
  const active = Math.min(index, rows.length - 1)
  function choose(row: WorkspaceEntry) {
    if (!addFiles(context, [row])) notifyUndo({ text: t.invalid })
    close(true)
  }
  useEffect(() => {
    const outside = (e: Event) => {
      if (!menu.current?.parentElement?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [close])
  return (
    <div className="nv-reference-picker" ref={menu}>
      <input
        type="search"
        autoFocus
        aria-controls={id}
        aria-activedescendant={active >= 0 ? id + '-' + active : undefined}
        aria-label={t.referenceSearch}
        placeholder={t.referenceSearch}
        value={query}
        onChange={(e) => {
          search(e.currentTarget.value)
          focus(0)
        }}
        onKeyDown={(e) => {
          if (guard.current?.guards(e.nativeEvent)) return
          if (e.key === 'Escape') {
            e.stopPropagation()
            e.preventDefault()
            close(true)
            return
          }
          if (!rows.length) return
          if (e.key === 'Enter') {
            e.preventDefault()
            if (!e.repeat && rows[active]) choose(rows[active]!)
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            focus((active + rows.length + (e.key === 'ArrowUp' ? -1 : 1)) % rows.length)
          }
        }}
      />
      <ReferenceOptions {...{rows,active,id,focus,choose}}/>
    </div>
  )
}

export function ReferencePicker({
  context,
  enabled,
  disabled,
  field,
}: {
  context: DraftContext
  enabled: boolean
  disabled: boolean
  field: RefObject<HTMLTextAreaElement>
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="nv-attach">
      <ActionButton
        action="attach"
        disabled={disabled || !enabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        {...(!enabled && { title: t.needsTools })}
        onClick={() => setOpen(!open)}
      />
      {open && enabled && !disabled && (
        <Picker
          context={context}
          close={(restore) => {
            setOpen(false)
            if (restore) field.current?.focus()
          }}
        />
      )}
    </div>
  )
}
