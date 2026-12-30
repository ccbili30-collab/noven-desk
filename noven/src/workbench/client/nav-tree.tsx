/** The project drawer reads the same entries as the sidebar and canvas. */
import { Button, glyph } from 'noven-controls'
import { useEffect, useState } from 'react'
import type { WorkspaceEntry, WorkspaceIndex } from 'noven-ledger/workspace-model'
import { isImageName } from './api.ts'

/** Basename without extension; a bare `index` entry names its parent folder. */
export function stem(rel: string): string {
  const name = rel.split('/').pop() ?? rel
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  if (base === 'index') {
    const dir = rel.split('/').slice(0, -1).pop()
    if (dir !== undefined && dir !== '') return dir
  }
  return base
}

interface FileRows {
  readonly index: WorkspaceIndex<WorkspaceEntry>
  readonly selected: string | null
  readonly onPick: (path: string) => void
}

/** Render direct children on expansion, or matching originals for a search. */
export function StageTreeRows({ query = '', ...props }: FileRows & { query?: string }) {
  const needle = query.trim().toLowerCase()
  const rows = needle
    ? props.index.visible.filter(row => !row.dir && row.path.toLowerCase().includes(needle))
    : props.index.contents('')
  return (
    <div className="noven-stage-tree-scroll">
      {rows.map(row => <StageRow key={row.path} {...props} row={row} depth={0} />)}
      {needle && rows.length === 0 && <div className="noven-wb-tree-row noven-wb-tree-pending">—</div>}
    </div>
  )
}

function StageRow({ row, depth, ...props }: FileRows & { row: WorkspaceEntry; depth: number }) {
  const { path } = row
  const { index, selected, onPick } = props
  const contains = !!selected?.startsWith(path + '/')
  const [open, setOpen] = useState(contains)
  useEffect(() => { if (contains) setOpen(true) }, [contains])
  const style = { paddingLeft: `calc(var(--nv-tool-edge) + ${depth} * var(--nv-indent))` }
  const name = path.split('/').at(-1)
  if (row.dir) {
    const children = index.contents(path)
    return (
      <>
        <Button variant="plain" type="button" className="noven-wb-tree-row noven-wb-tree-dir" style={style}
          aria-expanded={open} onClick={() => { setOpen(o => !o) }}>
          <span className="noven-wb-tree-chevron" data-open={open}>{glyph('right')}</span>
          <span className="noven-wb-tree-glyph" aria-hidden="true">{glyph('folder')}</span>
          <span className="noven-wb-tree-label">{name}</span>
          <span className="noven-wb-tree-count">{children.length}</span>
        </Button>
        {open && children.map(child => <StageRow key={child.path} {...props} row={child} depth={depth + 1} />)}
      </>
    )
  }
  return (
    <Button variant="plain" type="button" className="noven-wb-tree-row noven-wb-tree-file" title={path} style={style}
      data-selected={selected === path} onClick={() => { onPick(path) }}>
      <span className="noven-wb-tree-chevron" aria-hidden="true" />
      <span className="noven-wb-tree-glyph" aria-hidden="true">{glyph(isImageName(path) ? 'pic' : 'file')}</span>
      <span className="noven-wb-tree-label">{name}</span>
    </Button>
  )
}
