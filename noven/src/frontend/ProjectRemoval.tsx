import { useState } from 'react'
import type { StudioThreads } from '../protocol/studio-threads.d.ts'
import type { Desk } from './desk.ts'
import { importantThread } from './assistant/thread-state.ts'
import { fmt, type ShellT } from './locales.ts'
import { projectIssue, type ProjectRow } from './projects-api.ts'
import { actionItem } from './ui/Actions.tsx'
import { notifyUndo } from './ui/interact.tsx'
import { Button, Modal, type MenuEntry } from './ui/primitives.tsx'
import './project-removal.css'

type Selection = ProjectRow & { readonly directoryId: string }
export type ProjectAction = (key: string, row: ProjectRow) => void

/** Only a registered local folder can be sent to this computer's trash. */
export function removalItems(row: ProjectRow): MenuEntry[] {
  if (row.misc) return []
  if (row.missing) return [actionItem('removeProject')]
  return [
    { type: 'separator', id: 'project-removal' },
    actionItem('removeProject'),
    ...(row.directoryId ? [actionItem('trashProject')] : []),
  ]
}

/** Keep the confirmation attached to the original folder even if its sidebar row changes. */
export function useProjectRemoval(t: ShellT, desk: Desk, threads: StudioThreads) {
  const [target, select] = useState<Selection>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const blocked = (row: ProjectRow) => !!row.directoryId && !!importantThread(
    threads.rows.filter(thread => thread.directoryId === row.directoryId)
  )
  const request: ProjectAction = (key, row) => {
    if (row.misc || busy) return
    if (blocked(row)) return notifyUndo({ text: t('me.home.agentBusy') })
    if (key === 'removeProject') {
      void desk.removeLibraryFromSidebar(row.root)
        .then(() => notifyUndo({ text: fmt(t, 'me.home.removed', { title: row.title }) }))
        .catch(cause => notifyUndo({ text: projectIssue(t, cause) }))
    } else if (key === 'trashProject' && row.directoryId && !row.missing) {
      fail('')
      select({ ...row, directoryId: row.directoryId })
    }
  }
  const close = () => select(undefined)
  const confirm = async () => {
    if (!target || busy) return
    if (blocked(target)) return fail(t('me.home.agentBusy'))
    wait(true)
    fail('')
    try {
      await desk.trashProject(target.root, target.directoryId)
      close()
      notifyUndo({ text: fmt(t, 'me.home.deleted', { title: target.title }) })
    } catch (cause) {
      fail(projectIssue(t, cause))
    } finally {
      wait(false)
    }
  }
  const dialog = target && <Modal open busy={busy} onClose={close}
    title={fmt(t, 'me.home.deleteTitle', { title: target.title })}
    closeLabel={t('me.profile.close')}
    footer={<>
      <Button variant="outline" size="sm" data-modal-autofocus disabled={busy} onClick={close}>
        {t('me.home.cancel')}
      </Button>
      <Button variant="danger" size="sm" disabled={busy} onClick={confirm}>
        {t('me.home.deleteConfirm')}
      </Button>
    </>}>
    <div className="nv-project-removal">
      <p>{fmt(t, 'me.home.deleteBody', { path: target.root })}</p>
      <p>{t('me.home.deleteNote')}</p>
      {error && <p role="alert">{error}</p>}
    </div>
  </Modal>
  return { request, dialog }
}
