/**
 * [设计意图] 同一对画框和文稿可以从会话、画布或展览打开。只有用户点运行才加载，
 * 停止后撤掉页面，切换项目或原件时回到静止。旧记录没有原件编号，每次单独确认，
 * 不替用户把同名文件写回旧记录。
 * @module noven-workbench/client/HtmlStage
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import { Button } from 'noven-controls'
import type { FrameSelection } from '../types.ts'
import { ProgramPreview } from './ProgramPreview.tsx'
import { frameUrl, probeFrame } from './api.ts'
import type { NovenWorkbenchKey } from './locales.ts'

export interface HtmlStageProps {
  readonly owner: DocumentOwner
  readonly view: FrameSelection
  readonly title?: string
  readonly original?: ReactNode
  readonly t: (key: NovenWorkbenchKey) => string
}

/** @returns A dormant player for the selected source and its frame. */
export function HtmlStage(props: HtmlStageProps) {
  const url = frameUrl(props.owner, props.view)
  const { source, frame } = props.view
  return (
    <ProgramPreview key={props.view.frameId ? JSON.stringify(props.view) : url} t={props.t} title={props.title ?? frame.split('/').pop() ?? frame} caption={source} source={props.original}>
      <FrameBody {...props} url={url} />
    </ProgramPreview>
  )
}

/** @returns One explicitly requested run. Stopping unmounts this component and cancels the probe. */
function FrameBody({ url: currentUrl, view, t }: HtmlStageProps & { readonly url: string }) {
  const [url] = useState(currentUrl)
  const [confirmed, confirm] = useState(!!view.frameId)
  const [attempt, retry] = useState(0)
  const [admitted, setAdmitted] = useState<string | null>()
  useEffect(() => {
    if (!confirmed) return
    const controller = new AbortController()
    void probeFrame(url, controller.signal).then(address => {
      if (!controller.signal.aborted) setAdmitted(address ?? null)
    })
    return () => controller.abort()
  }, [url, confirmed, attempt])
  if (!confirmed || admitted === null) {
    return (
      <div role="alert" className="noven-wb-stage-empty">
        <h1>{t(confirmed ? 'loadFailed' : 'stage.oldView')}</h1>
        <p>{view.frame}</p>
        <p>{view.source}</p>
        {confirmed && <p>{t('stage.frameHint')}</p>}
        <Button variant="ghost" size="sm" className="noven-wb-retry" onClick={() => {
          setAdmitted(undefined)
          confirm(true)
          retry(n => n + 1)
        }}>{t(confirmed ? 'stage.retry' : 'stage.confirmView')}</Button>
      </div>
    )
  }
  if (admitted === undefined) return <div className="noven-wb-stage-empty"><h1>…</h1></div>
  return <iframe className="noven-wb-html" sandbox="allow-scripts" src={admitted} title={view.frame} />
}
