import { workspaceIndex } from 'noven-ledger/workspace-model'
/** Choose a new original only after checking that the link is still the one shown. */
import { useMemo, useState } from 'react'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import type { ShellT } from '../locales.ts'
import { Button, Input, Modal } from '../ui/primitives.tsx'
import { placementFailure } from './LayoutNotice.tsx'
import { layoutRecord, LayoutConflict, stickerTarget } from 'noven-ledger/workspace-board'
import type { LayoutSession } from './layout-session.ts'
import { webSources } from './spatial-bridge.ts'

export interface LinkSelection {
  root?: string
  scope: string
  cap: string
  id: string
  target: string
  fileId: string | undefined
}
interface Props {
  link: LinkSelection
  tree: WorkspaceSnapshot | undefined
  board: unknown
  layout: LayoutSession
  t: ShellT
  close: () => void
}

interface Choice { id: string; fileId?: string; title: string; label: string }

/**
 * @param props One unavailable link and its current project.
 * @returns Searchable project items. Rebinding keeps the layout and never moves the chosen target.
 */
export function LinkPicker({ link, tree, board, layout, t, close }: Props) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(50)
  const [busy, setBusy] = useState(false)
  const data = layout.get().data
  const choices = useMemo(() => {
    const all: Choice[] = workspaceIndex(tree).visible.map(row => ({
      ...(row.fileId && { fileId: row.fileId }), id: (row.dir ? 'dir-' : 'file-') + row.path, title: row.theme?.title || row.title, label: row.path,
    }))
    for (const item of webSources(data).values()) {
      if (item?.url) all.push({ id: item.id, title: item.title, label: item.title + ' · ' + item.url })
    }
    return all
  }, [data, tree])
  const search = query.trim().toLocaleLowerCase()
  const matches = choices.filter(choice => !search || choice.label.toLocaleLowerCase().includes(search))
  async function choose(choice: Choice) {
    if (busy) return
    setBusy(true)
    try {
      if (layout.get().data !== data) throw new LayoutConflict()
      const current = layoutRecord(board)
      const desks = layoutRecord(current.layout)
      const rows = desks[link.cap]
      if (!Array.isArray(rows)) throw new LayoutConflict()
      const row = rows.find(sticker => sticker?.id === link.id)
      if (!row?.isPortal || row.portalTarget?.id !== link.target || row.portalTarget?.fileId !== link.fileId) throw new LayoutConflict()
      const next = { ...row, title: choice.title, portalTarget: stickerTarget(choice) }
      const cells = rows.map(sticker => sticker === row ? next : sticker)
      await layout.edit('noven.sp3:' + link.scope, { layout: { [link.cap]: rows } }, { layout: { [link.cap]: cells } }, current)
      close()
    } catch (reason) {
      // A retained retargeting draft is retried from the same notice as a move.
      if (layout.reports(reason)) return close()
      setBusy(false)
      placementFailure(layout, t, choice.title)(reason)
    }
  }
  return <Modal open busy={busy} title={t('spatial.link.retarget')} closeLabel={t('ui.cancel')} onClose={close}>
    <Input aria-label={t('spatial.link.query')} placeholder={t('spatial.link.query')} value={query}
      onChange={event => { setQuery(event.target.value); setLimit(50) }} data-autofocus />
    <div className="nv-link-options">
      {matches.slice(0, limit).map(option => <Button key={option.id} variant="ghost" disabled={busy}
        title={option.label} onClick={() => { void choose(option) }}><span>{option.label}</span></Button>)}
      {!matches.length && <span>{t('spatial.link.noMatch')}</span>}
      {matches.length > limit && <Button size="sm" onClick={() => setLimit(limit + 50)}>{t('spatial.link.more')}</Button>}
    </div>
  </Modal>
}
