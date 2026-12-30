import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Checkout, EngineeringCatalog, TerminalRun, TerminalSnapshot, UnavailableTask } from 'noven-protocol'
import { ActionButton, ActionBar, actionItem } from '../ui/Actions.tsx'
import { Menu, glyph, Button, Input } from '../ui/primitives.tsx'
import type { RunFocus } from './desk-context.ts'
import { client, openPreview } from './api.ts'
import { labels as l, message } from './locales.ts'
import type { StudioPoint } from '../../protocol/studio-work.d.ts'
import { SourceTarget } from './SourceTarget.tsx'
import { notifyUndo } from '../ui/interact.tsx'
import { TransferDialog } from './TransferDialog.tsx'
import { Changes } from './Changes.tsx'
import { EventLog } from './EventLog.tsx'
import { Recipes } from './Recipes.tsx'
import { RunBar } from './RunBar.tsx'
import { Terminal } from './Terminal.tsx'
import { Worktrees } from './Worktrees.tsx'
import './panel.css'

const key = (root: string) => 'noven.engineering.focus.' + root
function remembered(root: string) {
  try { return sessionStorage.getItem(key(root)) || undefined } catch { return undefined }
}

// A moved checkout can lose its Git row while a process is still alive. Keep a stop-only entry.
function includeActive(list: EngineeringCatalog | undefined, runs: TerminalRun[]) {
  if (!list) return
  const trees = [...list.trees]
  for (const run of runs) {
    if ((!run.endedAt || run.state === 'unknown') && !trees.some(tree => tree.id === run.tree)) {
      trees.push({ id: run.tree, path: run.cwd, kind: 'external', locked: true, missing: true,
        branch: run.branch || l.terminal, head: '' })
    }
  }
  return { ...list, trees }
}
type Props = {
  versions?: (()=>void)|undefined
  onHeight?: ((pixels: number) => void) | undefined
  expanded: boolean
  expand(next:boolean): void
  root: string
  revision: number
  close: () => void
  open: (tree: Checkout,ownerRoot:string) => Promise<string | undefined>
  registered: (path:string)=>string|undefined
  lost: UnavailableTask[]
  refreshActivity: () => void
  direct: ((text:string, point:StudioPoint) => void | Promise<boolean>) | undefined
  requested?: RunFocus | undefined
}

function Unavailable({ lost, stop, pending }: {
  lost: UnavailableTask[]
  stop: (task: UnavailableTask) => void
  pending: boolean
}) {
  const [id, select] = useState('')
  const task = lost.find(row => row.id === id) ?? lost[0]
  if (!task) return null
  return <div className="nv-engine-runs nv-engine-lost">
    <strong>{l.unavailable}</strong>
    <select title={task.root} aria-label={l.unavailable} value={task.id} onChange={e => select(e.target.value)}>
      {lost.map(row => <option key={row.id} value={row.id}>{row.pid} · {row.root}</option>)}
    </select>
    <span data-state={task.state}>{l[task.state]}</span>
    {task.state !== 'unknown' && <Button size="sm" disabled={pending || task.state === 'stopping'}
      icon={glyph('stop', 13)} onClick={() => stop(task)}>{l.stopLost}</Button>}
  </div>
}

export function Engineering({ root, revision, expanded, expand, close, open, registered, lost, refreshActivity, requested, direct, onHeight, versions }: Props) {
  const panel = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!panel.current || !onHeight) return
    const node=panel.current
    const fit=()=>onHeight(Math.ceil(node.getBoundingClientRect().height))
    const observer=new ResizeObserver(fit)
    observer.observe(node)
    fit()
    return ()=>{observer.disconnect();onHeight(0)}
  },[onHeight])
  const api = useMemo(() => client(root), [root])
  const [listing, update] = useState<EngineeringCatalog>()
  const [target, select] = useState(() => remembered(root))
  const [runs, change] = useState<TerminalRun[]>([])
  const [selected, focus] = useState<string>()
  const [error, fail] = useState('')
  const [input, edit] = useState('')
  const [timeout, limit] = useState(0)
  const [pending, busy] = useState(false)
  const [version, reconnect] = useState(0)
  const [diff, showDiff] = useState(false)
  const [transfer,showTransfer]=useState<'apply'|'history'>()
  const [events, showEvents] = useState(false)
  const [tools, showTools] = useState(false)
  const [copied, copy] = useState('')
  useEffect(() => {
    if (!copied) return
    const timer=window.setTimeout(()=>copy(''), 1800)
    return ()=>window.clearTimeout(timer)
  },[copied])
  const [height, resize] = useState<number>()
  const generation = useRef(0)
  const catalog = useMemo(() => includeActive(listing, runs), [listing, runs])
  const tree = catalog?.trees.find(tree => tree.id === target)
  const external = tree?.kind === 'external'
  const reviewing = diff && !!tree?.head && !external
  const records = runs.filter(item => item.tree === target)
  const current = records.find(item => item.id === selected) ?? records.at(-1)
  const runningPreset = records.some(item => item.recipe && (!item.endedAt || item.state === 'unknown'))
  const selectedRecipe = tree?.recipes?.find(item => item.command === input.trim())
  const blockedRecipe = tree?.serving ? l.problem.serving : tree?.buildRoot && runningPreset ? l.problem.building : undefined
  const canRun = !!tree && !external && !tree.missing && !pending
  const choose = useCallback((next: Checkout) => {
    try { sessionStorage.setItem(key(root), next.id) } catch { /* Focus is optional. */ }
    select(next.id)
    focus(undefined)
    edit('')
    fail('')
    copy('')
    showTools(false)
    showDiff(false)
  }, [root])

  const refresh = useCallback(async (id?: string) => {
    const index = ++generation.current
    refreshActivity()
    fail('')
    try {
      const result = await api<EngineeringCatalog>({ op: 'catalog' })
      if (generation.current !== index) return
      update(result)
      const choice = id ?? remembered(root)
      const row = result.trees.find(item => item.id === choice)
      if (id || !choice) choose(row ?? result.trees[0]!)
      else if (!row) fail(l.problem.stale)
      reconnect(v => v + 1)
    } catch (e) {
      const snapshot = await api<TerminalSnapshot>({ op: 'runs' }).catch(() => undefined)
      if (generation.current !== index) return
      const live = snapshot?.runs.find(r => !r.endedAt || r.state === 'unknown')
      update(live ? { repository: null, trees: [] } : undefined)
      if (live && snapshot) {
        change(snapshot.runs)
        select(live.tree)
        focus(live.id)
        reconnect(v => v + 1)
      }
      fail(message(e))
    }
  }, [api, choose, root, refreshActivity])
  useEffect(() => {
    let active = true
    void refresh(requested?.tree).then(() => { if (active && requested) focus(requested.id) })
    return () => { active = false; generation.current++ }
  }, [refresh, requested])

  // A concurrent edit or new checkout must not reset the author’s current command, focus or transcript.
  const previous = useRef(revision)
  useEffect(() => {
    if (previous.current === revision || pending) return
    previous.current = revision
    const index = generation.current
    const control = new AbortController()
    void api<EngineeringCatalog>({op:'catalog'}, control.signal).then(result => {
      if (!control.signal.aborted && index === generation.current) update(result)
    }, e => { if (!control.signal.aborted && index === generation.current) fail(message(e)) })
    return () => control.abort()
  }, [api, revision, pending])

  async function execute(action: () => Promise<unknown>) {
    if (pending) return
    fail('')
    busy(true)
    try { await action() } catch (e) { fail(message(e)) }
    finally { busy(false) }
  }
  const enter = (next:Checkout)=>{
    if(next.kind==='project'||next.missing){choose(next);return}
    if(next.kind==='external'&&!registered(next.path)){choose(next);return}
    void execute(async()=>{
      const latest=await api<EngineeringCatalog>({op:'catalog'})
      if(!latest.trees.some(row=>row.id===next.id&&row.path===next.path&&row.branch===next.branch&&row.kind===next.kind&&!row.missing))throw new Error('stale')
      if(!await open(next,root))throw new Error('stale')
    })
  }
  const start = (command: string | null, timeoutMs = 0, entry?: TerminalRun['entry']) => {
    if (!tree || !canRun) return
    if (blockedRecipe && (entry || tree.recipes?.some(item => item.command === command?.trim()))) return fail(blockedRecipe)
    void execute(async () => {
      const recipe = entry ?? tree.recipes?.find(item => item.command === command?.trim())
      const start = { tree: tree.id, timeoutMs, requestId: crypto.randomUUID() }
      const run = await api<TerminalRun>(recipe
        ? { ...start, op: 'launch', path: recipe.path, key: recipe.key, stamp: recipe.stamp }
        : { ...start, op: 'start', command })
      change(prev => prev.some(r => r.id === run.id) ? prev : [...prev, run])
      focus(run.id)
      if (command === input) edit('')
    })
  }
  const move = (value: number) => resize(Math.min(Math.max(value, 230), innerHeight * 0.82))
  return <section ref={panel} className="nv-engineering" aria-label={l.engineering} data-expanded={expanded || undefined}
    style={height && !expanded ? { height } : {}}>
    {!expanded && <div role="separator" tabIndex={0} aria-label={l.resize} aria-orientation="horizontal"
      className="nv-engine-resize" onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(innerHeight - e.clientY) }}
      onKeyDown={e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          move(e.currentTarget.parentElement!.offsetHeight + (e.key === 'ArrowUp' ? 22 : -22))
        }
      }} />}
    <header>
      <strong>{glyph('terminal', 17)}{l.engineering}</strong>
      {tree&&tree.kind!=='project'&&<small className="nv-engine-alone">{l.justHere} · {tree.branch||l.detached}</small>}
      <div className="nv-engine-location">
        <span title={tree?.path} aria-label={l.workdir} className="nv-engine-path"><bdi dir="ltr">{tree?.path ?? current?.cwd ?? root}</bdi></span>
        {!!copied && copied === tree?.path && <span role="status" aria-label={l.copied}>{glyph('check')}</span>}
      </div>
      <ActionBar>
        <Menu open={tools} portal compact autoFocus align="end"
          anchor={<ActionButton action="engineeringMenu" aria-haspopup="menu" aria-expanded={tools} onClick={()=>showTools(v=>!v)}/>}
          items={[actionItem('copyDirectory',{disabled:!tree}), actionItem('engineeringRefresh')]}
          onClose={()=>showTools(false)}
          onSelect={id=>{
            showTools(false)
            if(id==='engineeringRefresh') void refresh()
            if(id==='copyDirectory' && tree) {
              void navigator.clipboard.writeText(tree.path).then(()=>copy(tree.path),()=>fail(l.problem.copy))
            }
          }}/>
        <ActionButton action={expanded?'mini':'full'} label={expanded?l.collapse:l.expand} onClick={()=>expand(!expanded)}/>
        <ActionButton action="close" label={l.close} onClick={close}/>
      </ActionBar>
    </header>
    <Unavailable lost={lost} pending={pending} stop={task => void execute(async () => {
      try { await client(task.root)({ op: 'stop', id: task.id }) }
      finally { refreshActivity() }
    })} />
    {error && <div role="alert">{error}<ActionButton action="close" label={l.dismiss} onClick={()=>fail('')}/></div>}
    {catalog && <div className="nv-engine-content">
      {(!!catalog.repository || catalog.trees.length>1) &&
        <Worktrees api={api} catalog={catalog} selected={tree} runs={runs} pending={pending} choose={enter} inspect={choose} registered={registered} refresh={refresh} />}
      <div className="nv-engine-work">
        <div className="nv-engine-actions">
          <div className="nv-engine-tabs">
            <Button size="sm" aria-pressed={!reviewing} onClick={() => showDiff(false)}>{l.terminal}</Button>
            {tree?.head && !external && <Button size="sm" aria-pressed={reviewing} onClick={() => showDiff(true)}>{l.changes}</Button>}
            {versions && catalog.repository && tree?.kind==='project' && <Button size="sm" onClick={versions}>{l.revisions}</Button>}
            <Button size="sm" className="nv-engine-log" aria-label={l.event.tab} title={l.event.tab} onClick={() => showEvents(true)}>
              {glyph('clock', 14)}<span>{l.event.tab}</span>
            </Button>
          </div>
          {reviewing && tree?.kind==='managed' &&
            <Button size="sm" variant="outline" onClick={()=>showTransfer('apply')}>{l.transfer.review}</Button>}
          {reviewing && <Button size="sm" onClick={()=>showTransfer('history')}>{l.transfer.history}</Button>}
          {!reviewing && !!tree?.recipes?.length && <Recipes items={tree.recipes} edit={edit} />}
          {!reviewing && tree?.head && <code title={tree.head}>{tree.head.slice(0, 8)}</code>}
          {tree && tree.kind !== 'project' && !tree.missing && <Button size="sm" disabled={pending}
              onClick={() => void execute(() => open(tree,root))}>{l.mounted}</Button>}
          {!external && !reviewing && <Button variant="outline" size="sm" icon={glyph('plus', 14)} disabled={!canRun} onClick={() => start(null)}>{l.newTerminal}</Button>}
        </div>
        {events && <EventLog root={root} trees={catalog.trees} close={() => showEvents(false)} />}
        {transfer && tree && <TransferDialog key={tree.id} api={api} tree={tree} history={transfer==='history'}
          blocked={pending || (transfer==='apply' && records.some(r=>!r.endedAt || r.state==='unknown'))}
          close={()=>showTransfer(undefined)} finish={text=>{
            showTransfer(undefined)
            notifyUndo({text})
            void refresh()
          }}/>}
        {reviewing && <Changes key={tree.id + ':' + version} api={api} tree={tree.id} revision={revision}
          blocked={pending || records.some(r => !r.endedAt || r.state === 'unknown')} fail={fail} />}
        <div className="nv-engine-console" hidden={reviewing}>
          {current && <RunBar runs={records} current={current} pending={pending || !canRun} select={focus} action={op => {
            if (op === 'preview') void execute(() => openPreview(api, current.id, root, current.tree, close))
            else if (op === 'retry') start(current.command, current.timeoutMs, current.entry)
            else void execute(() => api({ op, id: current.id }))
          }} />}
          {current?.point && <SourceTarget run={current} pending={pending || !!external || !direct} direct={text => {
            const {location,path,line,column,tag,fileId,revision} = current.point!
            void execute(async () => {
              const {valid} = await api<{valid:boolean}>({op:'selection', id:current.id, location})
              if (!valid) return fail(l.pointChanged)
              if (!direct || (await direct(text, {
                root: current.cwd, directoryId: current.tree, ref: {path, fileId, revision, folder:false},
                text: l.pointed+' · '+line+':'+column+' <'+tag+'>\n',
              })) === false) return fail(l.pointChanged)
            })
          }} />}
          <Terminal api={api} readOnly={!tree || external || tree.missing} id={current?.id} refresh={version} change={change} fail={fail} />
          {!current && <div className="nv-engine-empty">
            <b>{!tree || tree.missing ? l.missingPath : external ? l.other : l.empty}</b>
            {!external && <span>{l.trust}</span>}
          </div>}
          {selectedRecipe && (blockedRecipe || selectedRecipe.detail || tree?.buildRoot) && <small>{blockedRecipe ?? selectedRecipe.detail ?? l.prepare}</small>}
          {!external && <form className="nv-engine-command" onSubmit={e => { e.preventDefault(); if (input.trim()) start(input, timeout) }}>
            <Input icon={glyph('terminal', 15)} aria-label={l.command} placeholder={l.prompt} disabled={!canRun}
              spellCheck={false} autoComplete="off" value={input} onChange={e => edit(e.target.value)} maxLength={8192} />
            <select title={l.timeoutLabel} aria-label={l.timeoutLabel} value={timeout} onChange={e => limit(Number(e.target.value))}>
              <option value={0}>{l.noLimit}</option>
              <option value={30000}>30 {l.seconds}</option>
              {[2, 10, 30, 60].map(n => <option key={n} value={n * 60000}>{n} {l.minutes}</option>)}
            </select>
            <Button size="sm" variant="primary" icon={glyph('play', 13)} disabled={!canRun || !input.trim() || !!(selectedRecipe && blockedRecipe)} type="submit">{l.run}</Button>
          </form>}
        </div>
      </div>
    </div>}
  </section>
}
