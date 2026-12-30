/** Surface recoverable layout errors without substituting an empty workspace. */
import { useEffect, useState } from 'react'
import { askConfirm, notifyUndo } from '../ui/interact.tsx'
import { downloadBlob } from '../ui/download.ts'
import { workspaceIssue, type WorkspaceSnapshot } from '../workspace-api.ts'
import { fmt, type ShellT } from '../locales.ts'
import { ActionBar,ActionButton } from '../ui/Actions.tsx'
import { Button,glyph } from '../ui/primitives.tsx'
import { DraftButton } from '../ui/DraftButton.tsx'
import type { LayoutSession } from './layout-session.ts'

/** Short reads need no visible interruption. Errors bypass this delay. */
function PendingFiles({ t, retry }: { t: ShellT; retry: () => void }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 200)
    return () => clearTimeout(timer)
  }, [])
  return slow ? <div className="nv-layout-notice" role="status">
    <span>{t('canvas.files.loading')}</span>
    <ActionButton action="retry" onClick={retry}/>
  </div> : null
}

/** Show a separate operation error only if this draft did not already account for it. */
export function placementFailure(layout: LayoutSession, t: ShellT, name?: string) {
  return (error: unknown) => {
    if (layout.reports(error)) return
    const reason = workspaceIssue(t, error)
    notifyUndo({ text: name ? fmt(t, 'ui.receipt.failedReason', { name, reason }) : reason })
  }
}

/**
 * [设计意图] 文稿与画布只展示同一份排版提醒。下载选择跟着项目走，切换前景时保留。
 * 提醒在文稿内单独占一行，避免叠在正文和保存状态上。文稿写入与排版写入各自确认。
 */
export function useLayoutNotice({ layout, snapshot, t, readTree, tree, created }: {
  layout: LayoutSession
  snapshot: ReturnType<LayoutSession['get']>
  t: ShellT
  created?: string | undefined
  tree?: WorkspaceSnapshot | undefined
  readTree?: (() => void) | undefined
}) {
  const { data, status, more, windowOnly, retrying } = snapshot
  const [requested, setRequested] = useState<unknown>()
  const issue = tree?.issues?.[0]
  const paths = tree?.issues?.map(item => item.path)
  const warning = tree?.failed ? t('spatial.tree.failedRead') : issue
    ? fmt(t, issue.reason === 'name' ? 'spatial.tree.unusableName' : 'spatial.tree.unreadable', { path: issue.path }) : undefined
  if (readTree && (status === 'ready' || status === 'loading') && !more) return !warning
    ? <PendingFiles t={t} retry={readTree}/> : <div className="nv-layout-notice" role="alert">
    {glyph('alert')}
    <span title={paths?.join('\n')}>{warning}</span>
    <ActionButton action="retry" onClick={readTree}/>
  </div>
  if (status === 'loading' || (status === 'ready' && !more)) return null
  const saveCopy = () => {
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'noven-layout-' + Date.now() + '.json')
    setRequested(data)
  }
  const useDisk=async()=>{
    // A browser can cancel or block the download. Only an explicit decision
    // about this particular draft may discard it.
    const discard=await askConfirm({title:t('spatial.layout.reload'),body:t('spatial.layout.discardRisk'),
      cancel:t('ui.cancel'),confirm:t('spatial.layout.discard'),danger:true})
    if(discard)await layout.useDisk(snapshot).catch(()=>undefined)
  }
  const pending=status==='unsaved'&&!windowOnly
  const detail=windowOnly?t(status==='conflict'?'spatial.layout.changedWindowOnly':'spatial.layout.windowOnly')
    :t(status==='conflict'?'spatial.layout.conflict':pending?'spatial.layout.unsaved':'spatial.layout.unreadable')
  const accessible=(created?fmt(t,'spatial.layout.created',{path:created}):'')+detail
  return <div className="nv-layout-notice" role="alert">
    {warning && <span title={paths?.join('\n')}>{warning}</span>}
    <DraftButton disabled={!!windowOnly || !!retrying} more={more} label={t('spatial.layout.nextDraft')} onClick={() => { void layout.next().catch(() => undefined) }} />
    {status !== 'ready' && <>
      <LayoutRecovery label={pending?t('spatial.layout.pending'):detail} detail={accessible} retrying={!!retrying}
        retry={() => { readTree?.(); void layout.retry().catch(() => undefined) }}
        saveCopy={status!=='unreadable'?saveCopy:undefined}/>
      {requested===data && status!=='unreadable' &&
        <Button size="sm" variant="ghost" disabled={retrying} onClick={()=>{void useDisk()}}>{t('spatial.layout.reload')}</Button>}
    </>}
  </div>
}

/** Name the affected object. Use familiar actions for the two reversible choices. */
export function LayoutRecovery({label,detail,retry,saveCopy,retrying=false}:{
  label:string;detail:string;retry:()=>void;saveCopy:(()=>void)|undefined;retrying?:boolean
}){
  return <>
    <span className="nv-layout-status" title={detail} aria-label={detail}>
      {glyph('alert')}{label}
    </span>
    <ActionBar>
      <ActionButton action={saveCopy?'retryLayout':'retry'} onClick={retry} disabled={retrying} aria-busy={retrying||undefined}/>
      {saveCopy!==undefined&&<ActionButton action="exportLayout" onClick={saveCopy}/>}
    </ActionBar>
  </>
}
