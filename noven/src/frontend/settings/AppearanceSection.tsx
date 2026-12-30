/**
 * Scene editor: display preferences, reading typography, background layers,
 * soundtrack, entrance film, and contrast readout.
 * @module noven-shell/client/settings/AppearanceSection
 */
import { useId, useRef, useState, type ReactNode } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import { Button, SegmentedControl, Switch, Icon, Menu, type MenuItem } from '../ui/primitives.tsx'
import { fmt, type ShellT } from '../locales.ts'
import {
  BODY_CONTRAST, surfaceLegibility,
  type AppearanceFocus, type AppearanceInk, type AppearanceMaterial, type AppearanceViewMode, type SceneSurface, type SceneView,
} from '../../appearance/model.ts'
import { injectLazyStyle } from '../style.ts'
import { SETTINGS_APPEARANCE_CSS } from '../styles/settings-appearance.ts'
import { updateAppearance, uploadAppearanceAudio, uploadAppearanceImage, uploadAppearanceVideo, useAppearance } from '../appearance.tsx'
import { playEntranceFilm } from '../entrance-film.ts'
import { DEFAULT_MINT_HEX, resetDisplayPrefs, type ReadingFont, type ReadingSize, type VisualStyle, updateDisplayPrefs, useDisplayPrefs } from '../palettes.ts'

injectLazyStyle('settings-appearance', SETTINGS_APPEARANCE_CSS)

type Layer = 'frame' | 'canvas' | 'conversation'
type Mode = 'inherit' | 'builtin' | 'off' | 'image'
type UploadKind = { kind: 'layer'; layer: Layer; objectKey: string | undefined } | { kind: 'audio' | 'avatar' | 'video' }

const FOCI: readonly AppearanceFocus[] = ['center', 'top', 'bottom', 'left', 'right']
const MATERIALS: readonly AppearanceMaterial[] = ['auto', 'frosted', 'clear']
const INKS: readonly AppearanceInk[] = ['auto', 'light', 'dark']
const ACCEPT: Record<UploadKind['kind'], string> = {
  layer: 'image/png,image/jpeg,image/webp,image/gif',
  avatar: 'image/png,image/jpeg,image/webp,image/gif',
  audio: 'audio/mpeg,audio/wav,audio/ogg',
  video: 'video/mp4,video/quicktime,video/webm,.m4v',
}

function Row({ title, description, children, className = '' }: {
  readonly title: string; readonly description?: string; readonly children: ReactNode; readonly className?: string
}): ReactNode {
  return (
    <div className={`nv-ap-row ${className}`}>
      <div className="nv-ap-row-text">
        <div className="nv-ap-title">{title}</div>
        {description !== undefined && <div className="nv-ap-description">{description}</div>}
      </div>
      <div className="nv-ap-control">{children}</div>
    </div>
  )
}

function Select({ label, value, items, onChange }: {
  readonly label: string; readonly value: string; readonly items: readonly MenuItem[]; readonly onChange: (v: string) => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  const current = items.find(i => i.id === value)?.label ?? value
  return (
    <Menu open={open} portal align="end" items={[...items]} selectedId={value}
      onSelect={(id) => { setOpen(false); onChange(id) }} onClose={() => { setOpen(false) }}
      anchor={(
        <Button variant="ghost" size="md" className="nv-ap-select" aria-label={label} aria-haspopup="menu" aria-expanded={open}
          onClick={() => { setOpen(p => !p) }} style={{ justifyContent: 'space-between', gap: 10, padding: '0 14px', border: 0 }}>
          <span>{current}</span>
          <Icon name="down" size={14} aria-hidden="true" />
        </Button>
      )}
    />
  )
}

const modeOf = (s: SceneSurface | undefined): Mode => s === undefined ? 'inherit' : s.kind === 'builtin' ? 'builtin' : s.kind === 'off' ? 'off' : 'image'
const pathOf = (s: SceneSurface | undefined): string => s?.kind === 'image' ? s.path : ''

function verdictOf(view: SceneView, s: SceneSurface): { worst: string; veil: string } | undefined {
  if (s.kind !== 'image') return undefined
  const m = view.metrics[s.path]
  const v = surfaceLegibility(s, m)
  return v.worst === null ? undefined : { worst: `${v.worst.toFixed(1)}:1`, veil: `${Math.round(v.veil * 100)}%` }
}

export function AppearanceSection({ sessionId, t, sections = 'all', filePath, objectId, nativeHost = false }: {
  readonly sessionId: DocumentOwner; readonly t: ShellT; readonly sections?: 'all' | 'session'; readonly filePath?: string; readonly objectId?: string; readonly nativeHost?: boolean
}): ReactNode {
  const view = useAppearance(sessionId, filePath, objectId)
  const id = useId()
  const project = sections === 'all' && !filePath
  const display = useDisplayPrefs()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [uploadTask, setUploadTask] = useState<UploadKind | undefined>()
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const fileInput = useRef<HTMLInputElement | null>(null)

  if (view === undefined) return <div className="nv-ap-note">{t('appearance.loading')}</div>

  const send = (body: Record<string, unknown>): void => {
    setBusy(true)
    chain.current = chain.current.then(() => updateAppearance(sessionId, body, filePath, objectId))
      .then(() => { if (body['action'] === 'reset') resetDisplayPrefs(); setError(false) }).catch(() => { setError(true) }).finally(() => { setBusy(false) })
  }

  const pickFile = (task: UploadKind): void => {
    setUploadTask(task)
    if (fileInput.current !== null) { fileInput.current.accept = ACCEPT[task.kind]; fileInput.current.click() }
  }

  const writeSurface = (layer: Layer, objectKey: string | undefined, mode: Mode, path = ''): void => {
    const target = objectKey === undefined ? 'workspace' : 'object'
    send({
      action: 'surface', layer, target, objectKey,
      surface: mode === 'inherit' ? null : mode === 'image' ? { kind: 'image', imagePath: path } : { kind: mode },
    })
  }

  const patchImage = (layer: Layer, s: Extract<SceneSurface, { kind: 'image' }>, patch: Record<string, unknown>): void => {
    send({
      action: 'surface', layer, target: project ? 'workspace' : 'object', objectKey: audioOwner,
      surface: { kind: 'image', imagePath: s.path, focus: s.focus, dim: s.dim, veil: s.veil, blur: s.blur, material: s.material, ink: s.ink, ...patch },
    })
  }

  const picture = (s: SceneSurface | undefined, layer: Layer, objectKey?: string): ReactNode => {
    const mode = modeOf(s)
    const path = pathOf(s)
    const items: MenuItem[] = [
      ...(objectKey !== undefined ? [{ id: 'inherit', label: t('appearance.followWorkspace') }] : []),
      { id: 'builtin', label: t('appearance.defaultImage') },
      { id: 'image', label: t('appearance.customImage') },
      { id: 'off', label: t('appearance.off') },
    ]
    return (
      <>
        <Select label={t('appearance.background')} value={mode} items={items} onChange={(v) => {
          const next = v as Mode
          if (next === 'image' && path === '') pickFile({ kind: 'layer', layer, objectKey })
          else writeSurface(layer, objectKey, next, path)
        }} />
        {mode === 'image' && <Button variant="outline" size="sm" onClick={() => { pickFile({ kind: 'layer', layer, objectKey }) }}>{t('appearance.changeImage')}</Button>}
      </>
    )
  }

  const veilRow = (layer: Layer, s: SceneSurface | undefined): ReactNode => {
    if (s?.kind !== 'image') return null
    const pct = Math.round((s.veil ?? 0.6) * 100)
    return (
      <Row title={t('appearance.veil')} description={t('appearance.veil.desc')}>
        <div className="nv-ap-range-control">
          <input type="range" min={0} max={100} step={5} value={pct} aria-label={`${t('appearance.veil')} · ${t(`appearance.${layer}`)}`}
            onChange={(e) => { patchImage(layer, s, { veil: Number(e.target.value) / 100 }) }} />
          <output>{pct}%</output>
        </div>
      </Row>
    )
  }

  const frameSurface = view.defaults.frame
  const canvasSurface = filePath ? view.overrides.tab?.surface : view.defaults.canvas
  const conversationSurface = project ? view.defaults.conversation : view.overrides.session?.surface
  const audioTarget = filePath ? 'tab' : sections === 'session' ? 'session' : 'workspace'
  const conversation = typeof sessionId === 'string' ? sessionId : sessionId.sessionId
  const audioOwner = audioTarget === 'tab' ? filePath : audioTarget === 'session' ? conversation : undefined
  const track = project ? view.defaults.audio : filePath ? view.overrides.tab?.audio : view.overrides.session?.audio
  const entranceFilm = view.entrance ?? null
  const layers: [Parameters<ShellT>[0], SceneSurface | undefined][] = []
  if (project) layers.push(['appearance.frame', frameSurface])
  if (sections === 'all') layers.push(['appearance.canvas', canvasSurface])
  if (!filePath) layers.push(['appearance.conversation', conversationSurface])

  return (
    <div className="nv-appearance" data-saving={busy || undefined}>
      <Row title={t('appearance.title')} description={busy ? t('appearance.saving') : t('appearance.autosave')} className="nv-ap-head">
        {project && (
          <Button variant="danger" size="sm" onClick={() => { if (window.confirm(t('appearance.restoreConfirm'))) send({ action: 'reset' }) }}>{t('appearance.restoreDefault')}</Button>
        )}
      </Row>

      {!nativeHost && (
        <Row title={t('appearance.softenAccents')}>
          <Switch label={t('appearance.softenAccents')} checked={display.softenAccents} onChange={softenAccents=>updateDisplayPrefs({softenAccents})}/>
        </Row>
      )}
      {project && (
        <>
          <div className="nv-mset-section">
            <div className="nv-mset-caption">{t('appearance.section.display')}</div>
            <div className="nv-mset-card">
              {!nativeHost && (
                <div className="nv-mset-field">
                  <span className="nv-mset-label">{t('appearance.view')}</span>
                  <SegmentedControl<AppearanceViewMode> id={id + '-view'} label={t('appearance.view')} value={view.visual.view} onChange={(next) => { send({ action: 'visual', view: next }) }}
                    options={[{ value: 'light', label: t('appearance.view.light') }, { value: 'dark', label: t('appearance.view.dark') }]} />
                </div>
              )}
              <div className="nv-mset-field">
                <span className="nv-mset-label">{t('appearance.surfaceStyle')}</span>
                <SegmentedControl<VisualStyle> id={id + '-surfaceStyle'} label={t('appearance.surfaceStyle')} value={display.visualStyle} onChange={(visualStyle) => { updateDisplayPrefs({ visualStyle }) }}
                  options={[{ value: 'pure-white', label: t('appearance.surfaceStyle.pureWhite') }, { value: 'warm-paper', label: t('appearance.surfaceStyle.warmPaper') }]} />
              </div>
              <div className="nv-accent-row">
                <span className="nv-accent-row-label">{t('appearance.accentColor')}</span>
                {display.accentPreset === 'custom' && (
                  <Button variant="ghost" size="sm" onClick={() => { updateDisplayPrefs({ accentPreset: 'mint', customAccentHex: DEFAULT_MINT_HEX }) }}>
                    {t('appearance.accentResetMint')}
                  </Button>
                )}
                <input type="color" className="nv-color-input" aria-label={t('appearance.accentColor')}
                  value={display.accentPreset === 'custom' ? display.customAccentHex : DEFAULT_MINT_HEX}
                  onChange={(e) => { updateDisplayPrefs({ accentPreset: 'custom', customAccentHex: e.target.value }) }} />
              </div>
            </div>
          </div>

          <div className="nv-mset-section">
            <div className="nv-mset-caption">{t('appearance.section.reading')}</div>
            <div className="nv-mset-card">
              <div className="nv-mset-field">
                <span className="nv-mset-label">{t('appearance.fontFamily')}</span>
                <SegmentedControl<ReadingFont> id={id + '-fontFamily'} label={t('appearance.fontFamily')} value={display.fontFamily} onChange={(fontFamily) => { updateDisplayPrefs({ fontFamily }) }}
                  options={(['sans', 'serif', 'kai'] as const).map(id => ({ value: id, label: t(`appearance.fontFamily.${id}`) }))} />
              </div>
              <div className="nv-mset-field">
                <span className="nv-mset-label">{t('appearance.fontSize')}</span>
                <SegmentedControl<ReadingSize> id={id + '-fontSize'} label={t('appearance.fontSize')} value={display.fontSize} onChange={(fontSize) => { updateDisplayPrefs({ fontSize }) }}
                  options={(['sm', 'md', 'lg'] as const).map(id => ({ value: id, label: t(`appearance.fontSize.${id}`) }))} />
              </div>
              <div className="nv-slider-row">
                <div className="nv-slider-row-head"><span>{t('appearance.lineSpacing')}</span><span className="nv-slider-row-val">{display.lineSpacing.toFixed(2)}</span></div>
                <input type="range" min={1.4} max={2.2} step={0.02} value={display.lineSpacing} onChange={(e) => { updateDisplayPrefs({ lineSpacing: Number(e.target.value) }) }} />
              </div>
              <div className="nv-slider-row">
                <div className="nv-slider-row-head"><span>{t('appearance.letterSpacing')}</span><span className="nv-slider-row-val">{`${(display.letterSpacing * 100).toFixed(1)}%`}</span></div>
                <input type="range" min={-0.02} max={0.12} step={0.005} value={display.letterSpacing} onChange={(e) => { updateDisplayPrefs({ letterSpacing: Number(e.target.value) }) }} />
              </div>
            </div>
          </div>

          <div className="nv-mset-caption" style={{ paddingTop: 12 }}>{t('appearance.section.scene')}</div>
          <Row title={t('appearance.frame')} description={t('appearance.lead')}>{picture(frameSurface, 'frame')}</Row>
          {veilRow('frame', frameSurface)}
        </>
      )}

      {sections === 'all' && (
        <>
          <Row title={filePath ? fmt(t, 'appearance.backgroundFor', { name: filePath }) : t('appearance.canvas')}
            description={t('appearance.background.desc')}>{picture(canvasSurface, 'canvas', filePath)}</Row>
          {veilRow('canvas', canvasSurface)}
        </>
      )}

      {!filePath && conversation && (
        <>
          <Row title={t(project ? 'appearance.conversation' : 'appearance.session')} description={t('appearance.background.desc')}>
            {picture(conversationSurface, 'conversation', project ? undefined : conversation)}
          </Row>
          {veilRow('conversation', conversationSurface)}
          <Row title={t('appearance.avatar')}>
            <Button variant="outline" size="sm" onClick={() => { pickFile({ kind: 'avatar' }) }}>{t('appearance.upload')}</Button>
            {view.avatar !== null && <Button variant="danger" size="sm" onClick={() => { send({ action: 'avatar', avatar: null }) }}>{t('appearance.default')}</Button>}
          </Row>
        </>
      )}

      <Row title={t('soundtrack.title')} description={t(project ? 'soundtrack.default.desc' : 'soundtrack.custom.desc')}>
        <span className="nv-ap-note">{track?.path ?? t(project ? 'soundtrack.off' : 'soundtrack.follow')}</span>
        <Button variant="outline" size="sm" onClick={() => { pickFile({ kind: 'audio' }) }}>{t('soundtrack.upload')}</Button>
        {track && <Button variant="danger" size="sm" onClick={() => { send({ action: 'audio', audioTarget, objectKey: audioOwner, audio: null }) }}>{t('soundtrack.remove')}</Button>}
      </Row>

      {project && (
        <Row title={t('entrance.title')} description={t('entrance.desc')}>
          <span className="nv-ap-note">{entranceFilm === null ? t('entrance.off') : entranceFilm}</span>
          <Button variant="outline" size="sm" onClick={() => { pickFile({ kind: 'video' }) }}>{t('entrance.upload')}</Button>
          {entranceFilm !== null && <Button variant="outline" size="sm" onClick={() => { playEntranceFilm(sessionId, entranceFilm, view.revision, true, view.defaults.entranceFileId) }}>{t('entrance.replay')}</Button>}
          {entranceFilm !== null && <Button variant="danger" size="sm" onClick={() => { send({ action: 'entrance', videoPath: null }) }}>{t('appearance.default')}</Button>}
        </Row>
      )}

      <Row title={t('appearance.readability')} description={t('appearance.readability.desc')}>
        <div className="nv-ap-verdicts">
          {layers.map(([key, surface]) => {
            const v = surface && verdictOf(view, surface)
            return (
              <span key={key} className="nv-ap-verdict" data-ok={v === undefined ? 'none' : Number.parseFloat(v.worst) >= BODY_CONTRAST ? 'ok' : 'low'}>
                {t(key)} {v === undefined ? '—' : `${v.worst} · ${v.veil}`}
              </span>
            )
          })}
        </div>
      </Row>

      {sections === 'all' && canvasSurface?.kind === 'image' && <Row title={t('appearance.advanced')} description={t('appearance.advanced.desc')}>
        <Button variant="ghost" size="sm" aria-expanded={advanced} onClick={() => { setAdvanced(!advanced) }}>
          {advanced ? t('appearance.hideAdvanced') : t('appearance.advanced')}
        </Button>
      </Row>}
      {advanced && canvasSurface?.kind === 'image' && (
        <div className="nv-ap-advanced">
          <Row title={t('appearance.focus')}>
            <Select label={t('appearance.focus')} value={canvasSurface.focus ?? 'center'}
              items={FOCI.map(id => ({ id, label: t(`appearance.focus.${id}`) }))}
              onChange={(focus) => { patchImage('canvas', canvasSurface, { focus }) }} />
          </Row>
          <Row title={t('appearance.material')}>
            <Select label={t('appearance.material')} value={canvasSurface.material ?? 'auto'}
              items={MATERIALS.map(id => ({ id, label: t(`appearance.material.${id}`) }))}
              onChange={(material) => { patchImage('canvas', canvasSurface, { material }) }} />
          </Row>
          <Row title={t('appearance.foreground')}>
            <Select label={t('appearance.foreground')} value={canvasSurface.ink ?? 'auto'}
              items={INKS.map(id => ({ id, label: t(`appearance.foreground.${id === 'auto' ? 'system' : id}`) }))}
              onChange={(ink) => { patchImage('canvas', canvasSurface, { ink }) }} />
          </Row>
        </div>
      )}

      {view.missingMedia?.length ? (
        <p className="nv-ap-error" role="status">{t('appearance.missing')} {view.missingMedia.join(' · ')}</p>
      ) : null}
      {error && <p className="nv-ap-error" role="alert">{t('appearance.error')}</p>}

      <input ref={fileInput} type="file" hidden onChange={(e) => {
        const file = e.target.files?.[0]; e.target.value = ''
        const task = uploadTask; setUploadTask(undefined)
        if (file === undefined || task === undefined) return
        const job = task.kind === 'layer'
          ? uploadAppearanceImage(sessionId, file).then(path => writeSurface(task.layer, task.objectKey, 'image', path))
          : task.kind === 'audio'
            ? uploadAppearanceAudio(sessionId, file).then(path => send({ action: 'audio', audioTarget, objectKey: audioOwner, audio: { audioPath: path, volume: 0.5, loop: true } }))
            : task.kind === 'video'
              ? uploadAppearanceVideo(sessionId, file).then(path => send({ action: 'entrance', videoPath: path }))
              : uploadAppearanceImage(sessionId, file).then(path => send({ action: 'avatar', avatar: { imagePath: path } }))
        void job.catch(() => { setError(true) })
      }} />
    </div>
  )
}
