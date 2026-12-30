import { isCardDocument } from 'noven-ledger/workspace-model'
/**
 * Unified workspace file viewer for the Spatial Focus overlay (`FilePreview.tsx`).
 *
 * Classifies any project file by extension and renders it natively via the
 * canonical `api/noven-frame` (media / PDF / HTML / binary) and document
 * store (Markdown / code / text) channels without ever hanging indefinitely
 * on unsupported binary files.
 * @module noven-shell/client/canvas/FilePreview
 */
import { mountProjectVideo } from './project-video.ts'
import { useState, useContext, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { CardBar } from './CardHost.ts'
import { downloadFile } from '../ui/download.ts'
import { ActionButton,actionItem } from '../ui/Actions.tsx'
import { ProgramPreview } from 'noven-workbench/client'
import { WorkspaceEditor } from './WorkspaceEditor.tsx'
import type { DocumentOwner } from 'noven-ledger/document-client'
import type { DocEntry } from '../canvas.tsx'
import type { ShellT } from '../locales.ts'
import { Menu, glyph } from '../ui/primitives.tsx'

import { classifyWorkspaceFile, fileExtension } from 'noven-ledger/workspace-board'
export { classifyWorkspaceFile, fileExtension, isTextEditableKind, type WorkspaceFileKind } from 'noven-ledger/workspace-board'

import { workspaceFrameUrl, workspaceHtmlFrameUrl } from 'noven-ledger/document-client'

export interface WorkspaceFileViewerProps {
  readonly startWriting?: boolean
  readonly manualSource?: boolean
  readonly onSourceMode?: (value:boolean)=>void
  readonly sourceAt?: import('./spatial-bridge.ts').SourceTarget
  readonly declaredCard?: boolean
  readonly unavailable?: boolean
  readonly nameTaken?: boolean
  readonly fileId?: string | undefined
  readonly settings?: import('../workbench.ts').NovenWorkbenchSettings
  readonly projectRoot?: string
  readonly saveCopy?: {
    readonly label: string
    readonly write: (value: string) => Promise<string | undefined>
  }
  readonly owner: DocumentOwner
  readonly path: string
  readonly title: string
  readonly doc: DocEntry | undefined
  readonly t: ShellT
  readonly onSave: (next: string, base: string | null, fileId: string) => Promise<'ok' | 'conflict' | 'error'>
}

type PreviewKind = 'image' | 'audio' | 'video' | 'office' | 'pdf'

function ProjectVideo({root,path,fileId,url,failed}: {
  root:string; path:string; fileId:string | undefined; url:string; failed:()=>void
}) {
  const stage = useRef<HTMLDivElement>(null)
  const onError = useRef(failed)
  onError.current = failed
  useLayoutEffect(() => mountProjectVideo(stage.current!,root,path,fileId,url,() => onError.current()),[root,path,fileId,url])
  return <div ref={stage} className="nv-fp-video-stage" />
}

/** One original, one download. A failed player never discards the source or fails the next opened file. */
function MediaPreview(p: {
  kind: PreviewKind
  projectRoot: string | undefined
  fileId: string | undefined
  frameUrl: string
  title: string
  path: string
  t: ShellT
}) {
  const { kind } = p
  const [frameUrl] = useState(p.frameUrl)
  const tools=useContext(CardBar)
  const [more,open]=useState(false)
  const save=()=>downloadFile(frameUrl,p.title)
  const [imgFit, setImgFit] = useState<'fit' | 'actual'>('fit')
  const zoom=()=>setImgFit(v=>v==='fit'?'actual':'fit')
  const [pixelCrisp, setPixelCrisp] = useState(false)
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null)
  const [mediaError, setMediaError] = useState(false)

  const format = kind === 'pdf' ? p.t('spatial.focus.pdf') : fileExtension(p.path).toUpperCase()
  const failed = () => { setMediaError(true) }
  const body = () => {
    if (mediaError) {
      return (
        <div className="nv-fp-center nv-fp-error" role="alert">
          <span>{p.t('spatial.focus.loadFailed')}</span>
          <code>{p.path}</code>
        </div>
      )
    }
    if (kind === 'office') return <iframe className="nv-fp-frame" src={`${frameUrl}&preview=html`} sandbox="" title={p.title} />
    if (kind === 'pdf') return <iframe className="nv-fp-frame" src={frameUrl} title={p.title} />
    if (kind === 'audio') {
      return (
        <div className="nv-fp-center">
          <div className="nv-fp-audio-card">
            <audio src={frameUrl} controls onError={failed} />
          </div>
        </div>
      )
    }
    if (kind === 'video') {
      if (p.projectRoot) return <ProjectVideo root={p.projectRoot} path={p.path} fileId={p.fileId} url={frameUrl} failed={failed} />
      return (
        <div className="nv-fp-video-stage">
          <video className="nv-fp-video" src={frameUrl} controls playsInline onError={failed} />
        </div>
      )
    }
    return (
      <div className="nv-fp-img-stage">
        <img
          src={frameUrl}
          alt={p.title}
          onDoubleClick={zoom}
          className={`nv-fp-img${imgFit === 'actual' ? ' is-actual' : ''}${pixelCrisp ? ' is-pixel' : ''}`}
          onLoad={(e) => {
            const el = e.currentTarget
            setImgSize({ w: el.naturalWidth, h: el.naturalHeight })
            if (el.naturalWidth > 0 && el.naturalWidth <= 256 && el.naturalHeight <= 256) {
              setPixelCrisp(true)
            }
          }}
          onError={failed}
        />
      </div>
    )
  }

  return (
    <div className="nv-fp-media-wrap">
      {tools&&createPortal(<div className="nv-media-tools">
        {kind==='image' && !mediaError
          ?<Menu open={more} selection="check" selectedId={pixelCrisp?'crispImage':undefined} portal compact autoFocus align="end" onClose={()=>open(false)}
            anchor={<ActionButton action="more" aria-expanded={more} aria-haspopup="menu" onClick={()=>open(!more)}/>}
            items={[
              {type:'label',id:'size',text:imgSize?`${format} · ${imgSize.w} × ${imgSize.h}`:format},
              actionItem(imgFit==='fit'?'actualImage':'fitImage'),
              actionItem('crispImage'),
              {type:'separator',id:'files'},
              actionItem('downloadFile')
            ]}
            onSelect={id=>{
              open(false)
              if(id==='actualImage'||id==='fitImage')zoom()
              if(id==='crispImage')setPixelCrisp(value=>!value)
              if(id==='downloadFile')save()
            }}/>
          :<ActionButton action="downloadFile" onClick={save}/>}
      </div>,tools)}
      {body()}
    </div>
  )
}

// Keep this launch address until the user stops. A subsequent run uses the
// current Session, even when the original stayed open through a handover.
function RunningDocument({ url, title }: { url: string; title: string }) {
  const [launch] = useState(url)
  return <iframe className="nv-fp-frame" src={launch} title={title}
    sandbox="allow-scripts allow-forms allow-popups allow-modals" />
}

export function WorkspaceFileViewer(p: WorkspaceFileViewerProps) {
  const identity = JSON.stringify([p.projectRoot || p.owner, p.path, p.fileId])
  const kind = classifyWorkspaceFile(p.path)
  const frameUrl = workspaceFrameUrl(p.owner, p.path, { fileId: p.fileId })
  if (kind === 'html') {
    if (p.unavailable || p.sourceAt) return <WorkspaceEditor {...p} />
    if (p.declaredCard && (!p.doc || p.doc.state === 'loading')) return <div className="nv-fp-center" role="status" aria-busy="true">{p.t('spatial.focus.loading')}</div>
    if (p.doc?.content && isCardDocument(p.doc.content) && p.doc.content.includes('<main>')) {
      return <WorkspaceEditor key={identity} {...p} card />
    }
    const htmlUrl = workspaceHtmlFrameUrl(p.owner, p.path, { fileId: p.fileId })
    return (
      <ProgramPreview key={identity} title={p.title} caption={p.path} t={p.t} source={<WorkspaceEditor {...p} />}>
        <RunningDocument url={htmlUrl} title={p.title} />
      </ProgramPreview>
    )
  }

  if (kind === 'markdown' || /(?:^|\/)readme$/i.test(p.path)) return <WorkspaceEditor {...p} markdown />

  if (kind === 'code') {
    return <WorkspaceEditor {...p} />
  }

  if (kind !== 'binary') {
    return <MediaPreview key={identity} kind={kind} projectRoot={p.projectRoot} fileId={p.fileId} frameUrl={frameUrl} title={p.title} path={p.path} t={p.t} />
  }
  return (
    <div className="nv-fp-center nv-fp-binary">
      <span className="nv-fp-bin-ic">{glyph('file', 36)}</span>
      <span className="nv-fp-bin-hint">{p.t('spatial.focus.unsupported')}</span>
      <ActionButton hit={36} action="downloadFile" onClick={()=>downloadFile(frameUrl,p.title)}/>
    </div>
  )
}
