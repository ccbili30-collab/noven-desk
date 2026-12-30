import { previewFor } from '../engineering/api.ts'
import { previewKind } from 'noven-ledger/web-asset-type'
import { command } from '../ui/action-locales.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { stickerFace, type LayoutData } from 'noven-ledger/workspace-board'
import { cardDesign, isCardDocument, leaf, type WorkspaceIndex, type WorkspaceEntry, type WorkspaceFile } from 'noven-ledger/workspace-model'
import { CardBar, CardDesign } from './CardHost.ts'
import { Button, glyph, MarkdownDelegateProvider } from '../ui/primitives.tsx'
import { novenLink } from '../document-protocols.ts'
/**
 * [设计意图] 展开的是眼前会话的一件作品。工作台、树和贴纸都进入同一个编辑器，
 * 共用草稿、冲突保护和另存副本。关闭只收起展开层，原桌面始终挂载。
 * 任何执行网页的入口都由同一个控件等待用户启动。
 */
import { useFileBackground } from './useCanvasScene.ts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ProgramBar,type Player,HtmlStage, WorkbenchStage } from 'noven-workbench/client'
import { docKey, type CanvasProps, type FocusOverlay } from '../canvas.tsx'
import { createProjectDoc } from '../create-note.ts'
import { ManuscriptChange, useWorkLight } from '../assistant/work-scene.tsx'
import { LazyPanelBoundary } from '../ui/lazy-boundary.tsx'
import { classifyWorkspaceFile, isTextEditableKind, WorkspaceFileViewer } from './FilePreview.tsx'
import { workspaceFrameUrl } from 'noven-ledger/document-client'


interface Host {
  readonly p: CanvasProps
  readonly layout: LayoutData
  readonly index: WorkspaceIndex<WorkspaceEntry>
  readonly projectRoot: string
  readonly reloadAllFromDisk: () => Promise<void>
}

function Document({ p, projectRoot, reloadAllFromDisk, path, fileId, unavailable, title, layout, original, index, startWriting, sourceAt, manualSource, onSourceMode }: Host & WorkspaceFile & { manualSource?: boolean; onSourceMode?: (value:boolean)=>void; startWriting?: boolean; sourceAt?: import('./spatial-bridge.ts').SourceTarget; title: string; original?: ReactNode }) {
  const frame = sourceAt ? undefined : stickerFace(layout, 'file-' + path).viewPath
  const frameId = frame && fileId && index.byPath.get(path)?.fileId === fileId ? index.byPath.get(frame)?.fileId : undefined
  const bindDesign = !!(frame && frameId && index.byPath.get(frame)?.card && index.byPath.get(path)?.card)
  const design = p.useDocs(docs => bindDesign && frame ? docs[docKey(p.owner, frame)] : undefined)
  const designTime = frame && index.byPath.get(frame)?.mtime
  useEffect(() => {
    if (bindDesign && frame && !unavailable) p.ensureDoc(p.owner, frame)
  }, [p.ensureDoc, p.owner, frame, frameId, designTime, bindDesign, unavailable])
  const settings = p.useWorkbench(s => s)
  const parent = path.slice(0, Math.max(0, path.lastIndexOf('/')))
  const parentId = parent ? index.byPath.get(parent)?.fileId : undefined
  const activeDoc = p.useDocs(docs => docs[docKey(p.owner, path)])
  const editable = isTextEditableKind(classifyWorkspaceFile(path))
  useEffect(() => {
    if (editable && !unavailable) p.ensureDoc(p.owner, path, sourceAt?.id)
  }, [p.ensureDoc, p.owner, path, editable, fileId, unavailable, sourceAt])
  const lost = unavailable || !!(fileId && activeDoc?.state === 'ready' && activeDoc.fileId !== fileId)
  // A folder occupying a lost file’s old path may belong to someone else.
  // Offer an explicit project-root copy when the original cannot vouch for it.
  const beside = !lost && activeDoc?.state === 'ready' && !!parentId
  const inProject = !!parent && !beside
  if (lost && !editable) {
    return <div className="nv-fp-center nv-fp-error" role="alert">{p.t('spatial.focus.sourceLost')}</div>
  }
  const source = original ?? (
    <WorkspaceFileViewer
      key={JSON.stringify([projectRoot, path, fileId])}
      owner={p.owner}
      declaredCard={!!index.byPath.get(path)?.card}
      {...(sourceAt && {sourceAt})}
      {...(manualSource && {manualSource})}
      {...(onSourceMode && {onSourceMode})}
      {...(startWriting && {startWriting})}
      path={path}
      title={title}
      doc={lost ? { state: 'missing', ...(fileId && { fileId }) } : activeDoc ?? (fileId ? { state: 'loading', fileId } : undefined)}
      unavailable={lost} fileId={fileId}
      nameTaken={!!fileId && !!index.byPath.get(path)?.fileId && index.byPath.get(path)?.fileId !== fileId}
      settings={settings}
      t={p.t}
      projectRoot={projectRoot}
      onSave={(next, base, fileId) => p.saveDoc(p.owner, path, next, base, fileId)}
      saveCopy={{
        label: p.t(inProject ? 'spatial.focus.saveToProject' : 'spatial.focus.saveCopy'),
        write: async text => {
          if (!projectRoot || p.currentRoot() !== projectRoot) return
          const filename = path.slice(path.lastIndexOf('/') + 1)
          const saved = await createProjectDoc({ root: projectRoot }, beside ? parent : '', beside ? parentId : undefined,
            { kind: 'text', filename, content: text })
          await reloadAllFromDisk()
          return saved
        },
      }}
    />
  )
  if (!lost && frame && frameId && fileId) {
    if (bindDesign) {
      const css = design?.state === 'ready' && design.fileId === frameId && design.content ? cardDesign(design.content) : ''
      return <CardDesign.Provider value={css}>{source}</CardDesign.Provider>
    }
    return <HtmlStage t={p.workbench.t} owner={p.owner} original={source}
      view={{ frame, source: path, frameId, sourceId: fileId }} />
  }
  return source
}

interface PanelProps extends Host {
  readonly onSourceMode?: (value:boolean)=>void
  readonly projectTitle:string
  readonly layoutNotice: ReactNode
  readonly focus: FocusOverlay
  readonly openFile: (path: string, title?: string, fileId?: string) => void
  readonly closeFocusAndRefresh: () => void
  readonly observeFile: (file: WorkspaceFile | null) => void
}

function Gallery({ p, projectRoot, reloadAllFromDisk, observeFile, layout, index }: PanelProps) {
  return (
    <WorkbenchStage {...p.workbench} owner={p.owner} projectRoot={projectRoot} observeFile={observeFile}
      index={index}
      refresh={() => { void reloadAllFromDisk() }}
      mediaUrl={path => workspaceFrameUrl(p.owner, path, { fileId: index.byPath.get(path)?.fileId })}
      renderFile={(file, original) => <Document p={p} layout={layout} index={index} original={original} projectRoot={projectRoot} reloadAllFromDisk={reloadAllFromDisk}
        {...file} title={file.path.split('/').at(-1) ?? file.path} />}
    />
  )
}

function cover(title:string,start:()=>void){
  const run=command('playPage').label
  return <div className="nv-page-cover">
    {glyph('globe',36)}
    <strong>{title}</strong>
    <ActionButton action="playPage" label={run+' '+title} caption={run} hit={36} tone="solid" onClick={start}/>
  </div>
}

function FileTools({player,full,expand}:{player:Player|undefined;full:boolean;expand():void}){
  // Only the centre play button starts a program. During a run, stop it
  // explicitly before switching to source. The window controls stay in place.
  return <>
    {player?.mode==='run'?<ActionButton action="stopPage" onClick={()=>player.change('idle')}/>
      :player?.editable&&<ActionButton action={player.mode==='source'?'preview':'source'}
        onClick={()=>player.change(player.mode==='source'?'idle':'source')}/>}
    <ActionButton action={full?'mini':'full'} onClick={expand}/>
  </>
}

/** Render only the active work in the owning session, keeping its desk underneath. */
export function FocusPanel(props: PanelProps) {
  const { p, focus, closeFocusAndRefresh } = props
  const panel = useRef<HTMLDivElement>(null)
  // Publish the usable area of the document to movable objects on the desk.
  // The original can be centred, full-screen, or have a pending layout notice.
  useLayoutEffect(() => {
    const area = panel.current?.closest<HTMLElement>('.nv-workspace')
    const body = panel.current?.querySelector<HTMLElement>('.nv-sp-focus-body')
    if (!area || !body) return
    const measure = () => {
      const desk = area.getBoundingClientRect(), page = body.getBoundingClientRect()
      const style = getComputedStyle(area)
      const metric = (name:string) => parseFloat(style.getPropertyValue('--nv-'+name))
      const bar = metric('bar-height')
      const available = page.height - bar - 2 * metric('tool-edge')
      // Keep the full workspace available if the terminal leaves only a sliver of the page.
      area.toggleAttribute('data-paper-room',available >= metric('floating-min-height'))
      const safe = available >= bar
      area.style.setProperty('--nv-paper-top', (safe ? Math.max(0,page.top-desk.top) : 0)+'px')
      area.style.setProperty('--nv-paper-bottom', (safe ? Math.max(0,desk.bottom-page.bottom+bar) : 0)+'px')
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(body)
    measure()
    return () => {
      observer.disconnect()
      area.removeAttribute('data-paper-room')
      area.style.removeProperty('--nv-paper-top')
      area.style.removeProperty('--nv-paper-bottom')
    }
  },[])
  // An explicit jump from the conversation hands the keyboard to the document.
  // Background updates must not steal a caret in the composer or in the editor itself.
  useLayoutEffect(() => {
    const trigger = document.activeElement
    if (!(trigger instanceof HTMLElement) || !trigger.closest('.nv-chat-ref')) return
    const opened = panel.current
    opened?.focus({ preventScroll:true })
    return () => {
      if (trigger.isConnected && opened?.contains(document.activeElement)) trigger.focus({ preventScroll:true })
    }
  }, [focus.kind, focus.kind === 'doc' ? focus.path : undefined])
  useFileBackground(panel, p.owner, focus.kind === 'doc' ? focus.path : undefined)
  const opened = p.useDocs(docs => focus.kind === 'doc' ? docs[docKey(p.owner, focus.path)] : undefined)
  const card = opened?.content && isCardDocument(opened.content)
  const file = focus.kind === 'doc' ? focus.path : undefined
  const identified = focus.kind==='doc' && !focus.unavailable && focus.fileId && props.index.byPath.get(focus.path)?.fileId===focus.fileId &&
    (opened?.state!=='ready' || opened.fileId===focus.fileId)
  const light = useWorkLight(identified ? focus.path : '',false)
  const label = (card ? focus.title?.replace(/\.html$/i, '') : focus.title) || p.t('spatial.focus.doc')
  const duplicate = file && props.index.visible.some(item => item.path !== file && leaf(item.path) === leaf(file))
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [player,setPlayer]=useState<Player>()
  const beforePreview = useCallback(async () => {
    const pending = p.pendingEditor.current
    return !pending || (await pending('preview') && p.pendingEditor.current === pending)
  }, [p.pendingEditor])
  const [focusFull, setFocusFull] = useState(false)
  const startPage = (title:string, start:()=>void) => cover(title, () => {
    // Only the saved, identified original can join a running desktop view.
    // Unsaved drafts and temporary content remain in their isolated viewer.
    if(file && identified && !card && previewKind(file)==='page'){
      const changedAt=props.index.byPath.get(file)?.changedAt
      if(changedAt!==undefined && previewFor(props.projectRoot)?.({file,changedAt})) return
    }
    start()
  })
  const body = focus.kind === 'workbench' ? <Gallery {...props} />
    : focus.kind === 'presented' ? <HtmlStage t={p.workbench.t} owner={p.owner}
      view={focus.view} title={focus.title} />
    : <Document {...props} {...focus} />
  return (
    <div className={`nv-sp-focus-bg${focusFull ? ' is-full' : ''}`} onClick={closeFocusAndRefresh}>
      <div ref={panel} data-work={light} data-work-path={identified ? focus.path : undefined} data-work-file={identified ? focus.fileId : undefined} data-source-key={focus.kind === 'doc' ? focus.sourceAt?.id : undefined} data-read-for={opened?.readFor} role="region" tabIndex={-1} aria-label={label} className={`nv-sp-focus-panel${focusFull ? ' is-full' : ''}`} onClick={e => e.stopPropagation()}>
        <div className="nv-sp-focus-head">
          {!focusFull&&<div className="nv-focus-trail">
            <Button variant="plain" data-noven-tree="start" title={command('showTree').label+' · '+props.projectTitle}
              onClick={event=>{event.stopPropagation();window.dispatchEvent(new CustomEvent('noven:show-tree',{detail:event.currentTarget}))}}>
              {glyph('folder',16)}<span>{props.projectTitle}</span>{glyph('down',12)}
            </Button>
            {file&&file.includes('/')&&<span>{file.slice(0,file.lastIndexOf('/'))}</span>}
          </div>}
          <span className="nv-sp-focus-title" title={file ?? label}>{label}
            {duplicate && file.includes('/') && <small> · {file.slice(0, file.lastIndexOf('/'))}</small>}
          </span>
          <div className="nv-sp-focus-actions">
            <div className="nv-card-bar" ref={setActions} />
            <FileTools player={player} full={focusFull} expand={()=>setFocusFull(v=>!v)}/>
            <ActionButton action="close" label={p.t('canvas.tab.close')} onClick={closeFocusAndRefresh}/>
          </div>
        </div>
        {file && identified && <ManuscriptChange path={file}/>}
        <div className="nv-sp-focus-body">
          <LazyPanelBoundary key={focus.kind === 'doc' ? JSON.stringify([props.projectRoot,focus.path,focus.fileId]) : JSON.stringify(focus)} t={p.t}>
            <MarkdownDelegateProvider linkProtocols={['noven:']} openLink={href => {
              const target = novenLink(href)
              if (target) props.openFile(target.path, undefined, props.index.byPath.get(target.path)?.fileId)
            }}>
              <ProgramBar.Provider value={focus.kind==='workbench'?{beforePreview}:{show:setPlayer,cover:startPage,beforePreview}}>
                <CardBar.Provider value={file ? actions : null}>{body}</CardBar.Provider>
              </ProgramBar.Provider>
            </MarkdownDelegateProvider>
          </LazyPanelBoundary>
        </div>
        {props.layoutNotice}
      </div>
    </div>
  )
}
