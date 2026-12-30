import { useEffect, useState } from 'react'
import type { ChangeList, ChangePatch, FileChange } from 'noven-protocol'
import { Button, Modal } from '../ui/primitives.tsx'
import { labels as l, message } from './locales.ts'
import { Diff } from './Diff.tsx'
import type { Call } from './api.ts'

function fileLabel(file: FileChange) {
  const suffix = file.restorable ? l.undo : file.untracked ? l.newFiles
    : file.added !== undefined ? '+' + file.added + '  −' + file.removed : ''
  return [file.path, suffix].filter(Boolean).join('   ')
}

type Props = { revision: number; api: Call; tree: string; blocked: boolean; fail: (s: string) => void }
export function Changes({ api, tree, blocked, fail, revision }: Props) {
  const [list, update] = useState<ChangeList>()
  const [path, choose] = useState('')
  const [patch, show] = useState<ChangePatch>()
  const [reload, refresh] = useState(0)
  const [dialog, prompt] = useState<'discard' | 'adopt' | 'retract'>()
  const [saving, save] = useState(false)
  const file = list?.files.find(file => file.path === path) ?? list?.files[0]

  useEffect(() => {
    const controller = new AbortController()
    // Keep the selected path across a refresh but never keep an approval for a previous diff.
    prompt(undefined)
    show(undefined)
    update(undefined)
    void api<ChangeList>({ op: 'changes', tree }, controller.signal).then(result => {
      if (!controller.signal.aborted) update(result)
    }).catch(error => { if (!controller.signal.aborted) fail(message(error)) })
    return () => controller.abort()
  }, [api, tree, reload, revision, fail])

  useEffect(() => {
    if (!file) return
    const controller = new AbortController()
    void api<ChangePatch>({ op: 'patch', tree, path: file.path }, controller.signal).then(result => {
      if (!controller.signal.aborted) show(result)
    }).catch(error => { if (!controller.signal.aborted) fail(message(error)) })
    return () => controller.abort()
  }, [api, tree, file, fail])

  async function apply() {
    if (saving || blocked || !file || !patch) return
    const transfer = dialog === 'adopt' || dialog === 'retract' ? patch.transfer : undefined
    const token = transfer?.token ?? patch.token
    const op = transfer?.op ?? patch.action
    if (!op || !token || (dialog && op !== dialog)) return
    save(true)
    fail('')
    try {
      const result = await api<{cleanupPending?:boolean}>({ op, token, path: file.path, tree })
      if (result?.cleanupPending) fail(l.cleanupPending)
      show(undefined)
      choose(file.path)
      update(undefined)
      refresh(value => value + 1)
    } catch (error) { fail(message(error)) }
    finally { save(false); prompt(undefined) }
  }

  if (!list) return null
  if (!file) return <div className="nv-engine-empty">{l.emptyChanges}</div>
  return <div className="nv-engine-changes">
    <div className="nv-engine-runs">
      <select aria-label={l.files} title={file.path} value={file.path} disabled={saving}
        onChange={e => { show(undefined); choose(e.target.value) }}>
        {list.files.map(item => <option key={item.path} value={item.path}>{fileLabel(item)}</option>)}
      </select>
      <small title={list.base}>{l.base} {list.base.slice(0, 8)}</small>
      {list.files.filter(item=>!item.restorable).length<=1 && patch?.transfer && <Button size="sm" variant={patch.transfer.op === 'adopt' ? 'primary' : 'outline'}
        disabled={saving || blocked} onClick={() => prompt(patch.transfer?.op)}>{l[patch.transfer.op]}</Button>}
      {patch?.action && <Button size="sm" variant="outline" title={blocked ? l.problem.busy : l[patch.action]}
        disabled={saving || blocked} onClick={() => patch.action === 'discard' ? prompt('discard') : void apply()}>{l[patch.action]}</Button>}
    </div>
    {(patch?.limited || list.limited) && <small>{l.limited}</small>}
    {patch?.conflict && <small>{l.cannotAdopt}</small>}
    {patch && !patch.diff && <small>{l.noPreview}</small>}
    {patch?.action === 'undo' && <small>{l.saved}</small>}
    <Diff key={file.path} value={patch?.diff??''}/>
    {dialog && <Modal className="nv-engineering-dialog nv-single-review" open title={l[dialog]} closeLabel={l.dismiss}
      busy={saving} onClose={() => prompt(undefined)} footer={<>
        <Button onClick={() => prompt(undefined)} disabled={saving}>{l.cancel}</Button>
        <Button variant={dialog === 'adopt' ? 'primary' : 'danger'} disabled={saving || blocked} onClick={() => void apply()}>{l[dialog]}</Button>
      </>}>
      {dialog !== 'discard' && <p>{l.destination} · {patch?.transfer?.branch || l.detached}</p>}
      <code>{file.path}</code>
      {dialog !== 'discard' && patch?.transfer &&
        <div className="nv-engine-changes"><Diff value={patch.transfer.diff}/></div>}
      <p>{dialog === 'adopt' ? l.adoptHint : dialog === 'retract' ? l.retractHint : l.discardHint}</p>
    </Modal>}
  </div>
}
