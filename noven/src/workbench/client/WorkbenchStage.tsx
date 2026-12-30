/** Explore the current project without creating or loading a second set of desks. */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import { Button, glyph } from 'noven-controls'
import { locateWorkspaceEntry, type WorkspaceEntry, type WorkspaceFile, type WorkspaceIndex } from 'noven-ledger/workspace-model'
import { classifyWorkspaceFile } from 'noven-ledger/workspace-board'
import { isImageName, type WorkbenchApi } from './api.ts'
import { ImageStage } from './ImageStage.tsx'
import type { NovenWorkbenchKey } from './locales.ts'
import { StageTreeRows, stem } from './nav-tree.tsx'
import { injectGalleryStyles } from './style.ts'
import type { createGalleryState } from './stage.ts'

export interface WorkbenchStageProps {
  readonly t: (key: NovenWorkbenchKey) => string
  readonly api: WorkbenchApi
  readonly owner: DocumentOwner
  readonly gallery: ReturnType<typeof createGalleryState>
  readonly projectRoot: string
  readonly index: WorkspaceIndex<WorkspaceEntry>
  readonly mediaUrl: (path: string) => string
  readonly renderFile: (file: WorkspaceFile, original?: ReactNode) => ReactNode
  readonly observeFile: (file: WorkspaceFile | null) => void
  readonly refresh: () => void
}

/** The drawer and pinned tree use the same selection and editor as the canvas. */
export function WorkbenchStage(props: WorkbenchStageProps) {
  const { t, api, owner, mediaUrl, index, observeFile } = props
  const stage = props.gallery(props.projectRoot)
  const { selected, mode, pinned } = useSyncExternalStore(stage.subscribe, stage.getSnapshot)
  const [treeOpen, setTreeOpen] = useState(false)
  const [query, setQuery] = useState('')
  const staged = selected && locateWorkspaceEntry(selected, index.visible)
  const stagedRel = staged?.path ?? null
  useLayoutEffect(() => {
    observeFile(staged)
    return () => { observeFile(null) }
  }, [observeFile, stagedRel, staged?.fileId, staged?.unavailable])
  useEffect(() => { injectGalleryStyles() }, [])

  const pick = (path: string) => {
    const row = index.byPath.get(path)
    if (!row?.fileId || row.dir) { props.refresh(); return }
    stage.patch({ selected: { path, fileId: row.fileId } })
    setTreeOpen(false)
    setQuery('')
  }
  const rows = <StageTreeRows index={index} selected={stagedRel} query={query} onPick={pick} />
  const innerCrumbs = stagedRel?.split('/').slice(0, -1) ?? []
  const [crumbsExpanded, setCrumbsExpanded] = useState(false)
  useEffect(() => { setCrumbsExpanded(false) }, [stagedRel])
  const crumbsFolded = !crumbsExpanded && innerCrumbs.length > 2
  const shownCrumbs = crumbsFolded ? innerCrumbs.slice(-2) : innerCrumbs
  const tailLabel = stagedRel ? stem(stagedRel) : t('stage.project')
  const image = staged && !staged.unavailable && isImageName(staged.path)
    ? <ImageStage key={staged.fileId ?? staged.path} t={t} owner={owner} imageRel={staged.path}
        fileId={staged.fileId} url={mediaUrl(staged.path)} api={api} />
    : undefined

  return (
    <div className="noven-stage-main">
      <header className="noven-stage-topbar">
        <nav className="noven-stage-crumbs">
          {stagedRel && (
            <Button variant="ghost" size="sm" className="noven-stage-crumb" style={{ height: 'auto' }}
              onClick={() => { stage.patch({ selected: null }) }}>
              {t('builtin.files')}
            </Button>
          )}
          {crumbsFolded && (
            <span className="noven-stage-crumb-pair">
              <span className="noven-stage-sep">/</span>
              <Button variant="ghost" size="sm" className="noven-stage-crumb noven-stage-crumb-more"
                style={{ height: 'auto' }}
                title={innerCrumbs.slice(0, -2).join(' / ')}
                onClick={() => { setCrumbsExpanded(true) }}>…</Button>
            </span>
          )}
          {shownCrumbs.map((crumb, index) => (
            <span key={index} className="noven-stage-crumb-pair">
              <span className="noven-stage-sep">/</span>
              <span className="noven-stage-crumb noven-stage-crumb-dir">{crumb}</span>
            </span>
          ))}
          {stagedRel && <span className="noven-stage-sep">/</span>}
          {pinned
            // 06d：树钉住时面包屑尾巴不带箭头也不再展开浮层。
            ? <span className="noven-stage-crumb noven-stage-crumb-tail">{tailLabel}</span>
            : (
              <Button variant="ghost" size="sm" className="noven-stage-crumb noven-stage-crumb-tail"
                style={{ height: 'auto' }}
                aria-expanded={treeOpen} onClick={() => { setTreeOpen(o => !o) }}>
                {tailLabel} <span className="noven-wb-tree-chevron" data-open={treeOpen}>▾</span>
              </Button>
            )}
        </nav>
        {!selected && (
          <div className="noven-stage-segment" role="tablist">
            {(['files', 'exhibition'] as const).map(option => (
              <Button key={option} variant="ghost" size="sm" role="tab" data-active={mode === option}
                aria-selected={mode === option} style={{ height: 'auto' }}
                onClick={() => { stage.patch({ mode: option }) }}>
                {option === 'files' ? t('builtin.files') : t('stage.exhibition')}
              </Button>
            ))}
          </div>
        )}
      </header>
      {treeOpen && !pinned && (
        <div className="noven-stage-tree-pop">
          <div className="noven-stage-tree-tools">
            <input value={query} placeholder={t('stage.treeSearch')}
              onChange={(e) => { setQuery(e.target.value) }} />
            <Button variant="ghost" size="sm" className="noven-stage-iconbtn noven-stage-tree-pinbtn"
              title={t('stage.treePin')} aria-label={t('stage.treePin')}
              onClick={() => { stage.patch({ pinned: true }); setTreeOpen(false); setQuery('') }}>{glyph('pin')}</Button>
          </div>
          {rows}
        </div>
      )}
      <div className="noven-stage-mid">
        <div className="noven-stage-canvas" data-bleed={stagedRel !== null || undefined}>
          {staged ? props.renderFile(staged, image)
            : mode === 'files' ? (
              <div className="noven-stage-files"><StageTreeRows index={index} selected={null} onPick={pick} /></div>
            ) : <StageExhibition {...props} onPick={pick} />}
        </div>
        {pinned && (
          <aside className="noven-stage-treepin">
            <header className="noven-stage-treepin-head">
              <strong className="noven-stage-treepin-titles">{t('builtin.files')}</strong>
              <Button variant="ghost" size="sm" className="noven-stage-iconbtn noven-stage-tree-pinbtn" data-active
                title={t('stage.treeUnpin')} aria-label={t('stage.treeUnpin')}
                onClick={() => { stage.patch({ pinned: false }) }}>{glyph('pin')}</Button>
            </header>
            <div className="noven-stage-tree-tools">
              <input value={query} placeholder={t('stage.treeSearch')}
                onChange={(e) => { setQuery(e.target.value) }} />
            </div>
            {rows}
          </aside>
        )}
      </div>
    </div>
  )
}

function StageExhibition(props: WorkbenchStageProps & { onPick: (path: string) => void }) {
  const { t, index, mediaUrl } = props
  const groups: WorkspaceEntry[] = []
  const documents: WorkspaceEntry[] = []
  const images: string[] = []
  for (const entry of index.visible) {
    if (entry.dir) { groups.push(entry); continue }
    const kind = classifyWorkspaceFile(entry.path)
    if (kind === 'image') images.push(entry.path)
    else if (kind === 'markdown' || kind === 'pdf' || kind === 'office' || /\.txt$/iu.test(entry.path)) documents.push(entry)
  }
  const heroRel = images[0]
  return (
    <div className="noven-wb-exhibition">
      <header>
        <small>{t('stage.exhibitionCount')
          .replace('{groups}', String(groups.length))
          .replace('{documents}', String(documents.length))
          .replace('{images}', String(images.length))}</small>
        <Button variant="ghost" size="sm" onClick={props.refresh}>{t('refresh')}</Button>
      </header>
      {heroRel !== undefined && (
        <Button variant="plain" type="button" className="noven-wb-exhibition-hero" onClick={() => { props.onPick(heroRel) }}>
          <img src={mediaUrl(heroRel)} alt={heroRel} />
          <strong>{heroRel.split('/').pop()}</strong>
        </Button>
      )}
      {groups.length > 0 && (
        <section><h2>{t('stage.groups')}</h2><div className="noven-wb-exhibition-groups">
          {groups.map(row => <span key={row.path}>{row.path}</span>)}
        </div></section>
      )}
      {documents.length > 0 && (
        <section><h2>{t('stage.documents')}</h2><div className="noven-wb-exhibition-cards">
          {documents.map(entry => (
            <Button variant="plain" key={entry.path} type="button" title={entry.path} onClick={() => { props.onPick(entry.path) }}>
              <strong>{entry.path.split('/').at(-1)}</strong>
              <small>{entry.path}</small>
            </Button>
          ))}
        </div></section>
      )}
      {images.length > 0 && (
        <section><h2>{t('stage.images')}</h2><div className="noven-wb-exhibition-cards">
          {images.map(rel => (
            <Button variant="plain" key={rel} type="button" title={rel} onClick={() => { props.onPick(rel) }}>
              <img src={mediaUrl(rel)} alt={rel} loading="lazy" />
              <strong>{rel.split('/').pop()}</strong>
              <small>{rel}</small>
            </Button>
          ))}
        </div></section>
      )}
      {documents.length === 0 && images.length === 0 && (
        <div className="noven-wb-stage-empty">
          <h1>{t('stage.empty')}</h1>
          <p>{t('stage.emptyHint')}</p>
        </div>
      )}
    </div>
  )
}
