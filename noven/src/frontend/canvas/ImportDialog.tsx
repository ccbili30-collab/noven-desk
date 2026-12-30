/** Preview and destination selection for the project that picked the file. */
import { useMemo, useState } from 'react'
import type { CanvasProps } from '../canvas.tsx'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import { Button, Modal, Switch } from '../ui/primitives.tsx'
import type { FolderTarget } from 'noven-ledger/workspace-model'
import { destinationChanged, DestinationField, destinationFolders } from './DestinationField.tsx'
import type { ImportPack } from './imports.ts'

/** @returns A cancellable preview. A selected folder stays pinned to its original identity. */
export function ImportDialog({ p, pack, tree }: { p: CanvasProps; pack: ImportPack; tree: WorkspaceSnapshot | undefined }) {
  const { t } = p
  const home = p.useProject(project => project?.title) || pack.root.split(/[/\\]/).pop() || pack.root
  const { report, busy, error } = pack
  const [limit, setLimit] = useState(50)
  const [raw, setRaw] = useState(false)
  const [selected, select] = useState<FolderTarget | undefined>(pack.folder)
  const folders = useMemo(() => destinationFolders(tree), [tree])
  const asFile = raw || !!report?.blocked || report?.kind === 'file'
  const target = selected?.path ?? ''
  const targetId = selected?.fileId
  const changed = destinationChanged(folders, selected)
  const close = () => p.imports.cancel(pack)
  const files = report?.files ?? []
  return <Modal open title={t('canvas.start.import')} busy={!!busy} onClose={close} closeLabel={t('canvas.tab.close')}
    footer={<>
      <Button variant="outline" disabled={busy} onClick={close}>{t('create.cancel')}</Button>
      <Button variant="accent" disabled={!report || busy || changed || error === 'unknown'}
        onClick={() => void p.imports.commit(pack, { target, ...(targetId && { targetId }), asFile })}>
        {t(busy ? 'import.wait' : 'create.import')}
      </Button>
    </>}>
    <div className="nv-import">
      <strong>{pack.name}</strong>
      {!report && !error && <span role="status">{t('import.read')}</span>}
      {report && <>
        {!asFile && <>
          <span>{t('import.count').replace('{files}', String(files.length))}</span>
          <ul>
            {files.slice(0, limit).map(file => <li key={file.path}>{file.path}</li>)}
            {files.length > limit &&
              <li><Button size="sm" variant="ghost" onClick={() => setLimit(limit + 100)}>{t('spatial.link.more')}</Button></li>}
          </ul>
        </>}
        {report.blocked ? <span role="note">{t('import.blocked')}</span> : report.kind !== 'file' &&
          <div className="nv-import-choice">
            <span>{t('import.original')}</span>
            <Switch checked={raw} label={t('import.original')} onChange={value => { if (!busy) setRaw(value) }} />
          </div>}
        <DestinationField t={t} folders={folders} selected={selected} select={select} disabled={busy} />
        <span className="nv-import-path" title={[pack.root, target].filter(Boolean).join('/')}>{[home, target].filter(Boolean).join(' / ')}</span>
        <span>{!asFile && report.kind === 'pack'
          ? t('import.folder').replace('{name}', report.suggestion) : t('import.protect')}</span>
      </>}
      {!changed && error && <span role="alert">{t(`import.error.${error}`)}</span>}
    </div>
  </Modal>
}
