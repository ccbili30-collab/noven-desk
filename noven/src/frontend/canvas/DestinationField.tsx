import { workspaceIndex } from 'noven-ledger/workspace-model'
/**
 * [设计意图] 新建和导入都在作者选中的真实目录落笔，保留另选项目顶层的权利。
 * 选择时同时记住目录身份和位置。树刷新时不替作者选择同名替身或退回大厅。
 * 目标移动后必须主动重新选择。目录的最终可写性仍由宿主在写入队列里核查。
 */
import type { FolderTarget } from 'noven-ledger/workspace-model'
import type { WorkspaceSnapshot } from '../workspace-api.ts'
import type { ShellT } from '../locales.ts'

/** @returns Current real folders excluding reserved contents of compound works. */
export function destinationFolders(tree?: WorkspaceSnapshot): ReadonlyMap<string, string> {
  const folders = new Map<string, string>()
  for (const row of workspaceIndex(tree).visible) {
    if (row.dir && row.fileId) folders.set(row.path, row.fileId)
  }
  return folders
}

/** @returns True if the pinned folder has gone away, moved or been replaced. */
export function destinationChanged(folders: ReadonlyMap<string, string>, selected?: FolderTarget) {
  return !!selected && selected.fileId !== folders.get(selected.path)
}

interface DestinationProps {
  t: ShellT
  folders: ReadonlyMap<string, string>
  selected: FolderTarget | undefined
  select(folder: FolderTarget | undefined): void
  disabled?: boolean | undefined
}

/** @returns One shared destination field, with an explicit root choice even after a conflict. */
export function DestinationField({ t, folders, selected, select, disabled }: DestinationProps) {
  const changed = destinationChanged(folders, selected)
  return <label className="nv-create-label">{t('import.destination')}
    <select className="nv-create-name" disabled={disabled} value={changed ? '/' : selected?.path ?? ''}
      onChange={event => {
        const path = event.target.value
        const fileId = folders.get(path)
        if (!path) select(undefined)
        else if (fileId) select({ path, fileId })
      }}>
      {changed && <option disabled value="/">{selected?.path}</option>}
      <option value="">{t('import.root')}</option>
      {Array.from(folders.keys(), path => <option key={path} value={path}>{path}</option>)}
    </select>
    {changed && <span role="alert">{t('import.error.conflict')}</span>}
  </label>
}
