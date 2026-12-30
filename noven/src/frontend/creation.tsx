import type { FolderTarget } from 'noven-ledger/workspace-model'
import type { WorkspaceSnapshot } from './workspace-api.ts'
import { destinationChanged, DestinationField, destinationFolders } from './canvas/DestinationField.tsx'
import { useId, useMemo, useState } from 'react'
import type { ShellT } from './locales.ts'
import { Button, Modal } from './ui/primitives.tsx'

/** Import uses the same owner but opens a file picker. */
export type CreateKind = 'doc' | 'import'

/** Resolved commands bound to the project where the user opened the dialog. */
export type CreateRequest = { folder?: FolderTarget } & (
  | { kind: 'doc'; name: string }
)

interface CreateDialogProps {
  readonly tree: WorkspaceSnapshot | undefined
  readonly folder: FolderTarget | undefined
  readonly kind: Exclude<CreateKind, 'import'>
  readonly t: ShellT
  readonly onSubmit: (request: CreateRequest) => void
  readonly onCancel: () => void
}

/** Name a new file or choose one of the built-in illustrated starting points. */
export function CreateDialog({ kind, tree, folder, t, onSubmit, onCancel }: CreateDialogProps) {
  const form = useId()
  const field = useId()
  const [target, setTarget] = useState(folder)
  const folders = useMemo(() => destinationFolders(tree), [tree])
  const [name, setName] = useState('')
  const title = 'create.doc.title'
  const ready = !destinationChanged(folders, target) && name.trim() !== ''
  const submit = () => {
    if (!ready) return
    const where = target ? { folder: target } : {}
    onSubmit({ ...where, kind, name: name.trim() })
  }
  return (
    <Modal open title={t(title)} closeLabel={t('canvas.tab.close')} onClose={onCancel}
      footer={<>
        <Button variant="outline" onClick={onCancel}>{t('create.cancel')}</Button>
        <Button type="submit" form={form} variant="accent" disabled={!ready}>{t('create.ok')}</Button>
      </>}>
      <form id={form} onSubmit={event => { event.preventDefault(); submit() }}>
        <label className="nv-create-label" htmlFor={field}>{t('create.field.name')}</label>
        <input id={field} className="nv-create-name" data-modal-autofocus value={name} placeholder={t('create.name.placeholder')}
          onChange={e => setName(e.target.value)} />
        <DestinationField t={t} folders={folders} selected={target} select={setTarget} />
      </form>
    </Modal>
  )
}
