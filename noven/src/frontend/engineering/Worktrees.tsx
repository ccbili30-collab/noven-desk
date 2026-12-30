import { ActionButton } from '../ui/Actions.tsx'
import { useState } from 'react'
import type { Checkout, EngineeringCatalog, TerminalRun } from 'noven-protocol'
import { glyph, Button, Input, Modal } from '../ui/primitives.tsx'
import { labels as l, message } from './locales.ts'
import type { Call } from './api.ts'

type Props = {
  api: Call
  catalog: EngineeringCatalog
  selected: Checkout | undefined
  choose: (tree: Checkout) => void
  inspect: (tree:Checkout)=>void
  registered:(path:string)=>string|undefined
  runs: TerminalRun[]
  refresh: (id?: string) => Promise<void>
  pending: boolean
}

export function Worktrees({ api, catalog, selected, choose, inspect, registered, runs, refresh, pending }: Props) {
  const [dialog, show] = useState<{ op: 'add' | 'remove'; tree: Checkout }>()
  const [branch, name] = useState('')
  const [saving, save] = useState(false)
  const [error, fail] = useState('')
  const source = catalog.trees[0]
  if (!source) return null
  const sourceId = source.id
  const create = dialog?.op === 'add'
  function close() { if (!saving) show(undefined) }
  function prompt(op: 'add' | 'remove', tree: Checkout) {
    fail('')
    name('')
    show({ op, tree })
  }

  async function submit(switchNow=true) {
    if (!dialog || saving) return
    save(true)
    fail('')
    try {
      const { tree } = dialog
      let id = sourceId
      if (create) {
        const added = await api<Checkout>({ op: 'add', base: tree.head, branch: branch.trim() })
        id = added.id
        if(switchNow){
          show(undefined)
          await refresh(sourceId)
          choose(added)
          return
        }
      } else await api({ op: 'remove', tree: tree.id, head: tree.head })
      show(undefined)
      await refresh(id)
    } catch (reason) { fail(message(reason)) }
    finally { save(false) }
  }

  return <div className="nv-engine-trees">
    <div className="nv-engine-tree-header"><strong>{l.tree}</strong>
      <select className="nv-engine-switch" aria-label={l.tree} value={selected?.id??''} disabled={pending}
        onChange={event=>{
          const next=catalog.trees.find(row=>row.id===event.target.value)
          if(next)choose(next)
        }}>
        {!selected && <option value="" disabled>{l.tree}</option>}
        {catalog.trees.map(tree=><option key={tree.id} value={tree.id}>
          {tree.branch||(!tree.head?l.noCommit:tree.head.slice(0,8))} · {tree.missing?l.missingPath:tree.path}
        </option>)}
      </select>
      <ActionButton action="newTree" title={source.head ? l.newTree : l.noGit}
        disabled={!source.head || pending} onClick={() => prompt('add', source)}/>
    </div>
    <div className="nv-engine-tree-list">
      {catalog.trees.map(tree => {
        const count = runs.filter(r => r.tree === tree.id && !r.endedAt).length
        const info = tree.missing ? l.missingPath : !catalog.repository ? l.ordinary : !tree.head ? l.noCommit
          : tree.kind === 'project' ? l.main : tree.kind === 'external' ? registered(tree.path) || l.external : tree.head.slice(0, 8)
        return <div className="nv-engine-copy" key={tree.id}><Button variant="plain" title={tree.kind==='external'?tree.path:l.switchTree+' · '+tree.path} aria-pressed={selected?.id === tree.id} disabled={pending} onClick={() => choose(tree)}>
          {tree.head ? glyph('branch', 15) : glyph('folder', 15)}
          <span><b>{tree.branch || (tree.head ? l.detached : l.main)}</b><small>{info}{tree.locked && ' · ' + l.locked}</small></span>
          {!!count && <small aria-label={l.running}>{count}</small>}
        </Button>
        {tree.kind==='managed'&&<Button variant="plain" disabled={pending} className="nv-engine-inspect"
          title={l.inspectTree} aria-label={l.inspectTree+' · '+tree.branch} onClick={()=>inspect(tree)}>{glyph('terminal',15)}</Button>}</div>
      })}
    </div>
    {selected?.kind === 'managed' && <Button className="nv-engine-remove" size="sm" icon={glyph('trash', 14)}
      disabled={selected.locked || pending || runs.some(r => r.tree === selected.id && (!r.endedAt || r.state === 'unknown'))}
      aria-label={l.remove} title={l.remove} onClick={() => prompt('remove', selected)}><span>{l.remove}</span></Button>}
    {dialog && <Modal open className="nv-engineering-dialog" title={create ? l.newTree : l.remove}
        busy={saving} closeLabel={l.dismiss} onClose={close} footer={<>
          <Button onClick={close} disabled={saving}>{l.cancel}</Button>
          {create&&<Button variant="outline" disabled={saving||!branch.trim()} onClick={()=>void submit(false)}>{l.add}</Button>}
          <Button variant={create ? 'primary' : 'danger'} disabled={saving || (create && !branch.trim())}
            type="submit" form="nv-engine-form">{create ? l.enterTree : l.confirmRemove}</Button>
        </>}>
      <form id="nv-engine-form" onSubmit={event => { event.preventDefault(); void submit() }}>
        <div><strong>{create ? l.source : l.tree}</strong>　{dialog.tree.branch || l.detached} · {dialog.tree.head.slice(0, 10)}</div>
        <code>{create ? catalog.repository : dialog.tree.path}</code>
        {create && <label>{l.branch}<Input data-modal-autofocus="" value={branch} disabled={saving} autoComplete="off"
          onChange={event => name(event.target.value)} maxLength={100} placeholder={l.placeholder} /></label>}
        <p>{create ? l.addHint : l.removeHint}</p>
        {error && <p role="alert">{error}</p>}
      </form>
    </Modal>}
  </div>
}
