import { fmt, type ShellT } from '../locales.ts'
import { askConfirm } from '../ui/interact.tsx'
import { spatialTrash } from './spatial-trash.ts'

/** Confirm the named originals only. Items trashed while this dialog is open survive. */
export async function removePermanently(
  t: ShellT,
  root: string | undefined,
  selection: string | readonly string[],
) {
  if (!root) return
  const single = typeof selection === 'string'
  const ids = single ? [selection] : [...new Set(selection)]
  const wanted = new Set(ids)
  const items = spatialTrash.getItems(root).filter((row) => wanted.has(row.id) && !row.recoverOnly)
  if (!items.length || items.length !== ids.length) return
  const confirmed = await askConfirm({
    title: t(single ? 'spatial.trash.purge' : 'spatial.trash.confirmEmpty'),
    body: fmt(t, items.length === 1 ? 'spatial.trash.warningOne' : 'spatial.trash.warning', {
      names: items
        .slice(0, 3)
        .map((row) => (row.web ? row.name : row.originPath || row.name))
        .join(', '),
      count: String(items.length),
    }),
    confirm: t('spatial.trash.purge'),
    cancel: t('ui.cancel'),
    danger: true,
  })
  if (confirmed) {
    if (single) await spatialTrash.purge(root, selection)
    else await spatialTrash.empty(root, ids, t('spatial.trash'))
  }
}
