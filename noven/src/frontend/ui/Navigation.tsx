import { ActionButton } from './Actions.tsx'
import type { ShellT } from '../locales.ts'
import { SplitSurface } from '../motion/SplitSurface.tsx'
import { fileGlyphFor } from './fileGlyph.tsx'
import { Button, glyph } from './primitives.tsx'
import { TreeCaption } from './TreeCaption.tsx'
import './navigation.css'

/** The selected half moves into its section. The original button stays available to close it. */
export function CreateProjectAction({ t, narrow, active, open, onClick, onChoose }: {
  t: ShellT
  narrow?: boolean
  active: boolean
  open: boolean
  onClick(): void
  onChoose(section: 'project' | 'assistants', source: HTMLButtonElement): void
}) {
  const project = <><span className="nv-split-dest">{glyph('folder',18)}</span>{t('create.projects')}</>
  const assistant = <>{glyph('assistant',18)}{t('create.bots')}</>
  return <div data-entry-zone="" className="nv-header-make">
    <SplitSurface open={open} enabled={!narrow} forwarded={active && !open} activate={onClick}
      source={<ActionButton action="createProject" className="nv-nav-row nv-launch" hit={36} label={t('create.make')}
        caption={narrow ? undefined : t('create.make')} aria-expanded={open} aria-pressed={active}
        onClick={onClick}/>}
      preview={[project,assistant]}
      options={<div className="nv-split">
        <Button variant="plain" onClick={e=>onChoose('project',e.currentTarget)}>{project}</Button>
        <Button variant="plain" onClick={e=>onChoose('assistants',e.currentTarget)}>{assistant}</Button>
      </div>}/>
  </div>
}

export function Fold({ open, toggle }: { open: boolean; toggle(): void }) {
  return (
    <ActionButton
      hit={24}
      action={open ? 'fold' : 'expand'}
      className="nv-stree-fold"
      aria-expanded={open}
      onClick={toggle}
    />
  )
}

export function ProjectBook({ name, current, onClick }: { name: string; current: boolean; onClick(): void }) {
  return (
    <Button
      variant="plain"
      className="nv-stree-root-main"
      title={name}
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
    >
      <span className="nv-stree-root-ic">{glyph('projectBook', 20)}</span>
      <span className="nv-stree-root-lbl">{name}</span>
    </Button>
  )
}

/** Only display metadata crosses this boundary. Opening, selection and dragging stay in the live tree. */
export function TreeEntryFace({
  name,
  path = name,
  folder,
  selected,
}: {
  name: string
  path?: string
  folder?: 'theme' | 'folio' | 'folioOpen' | undefined
  selected?: boolean
}) {
  return (
    <>
      <span className="nv-stree-ic">
        {selected ? glyph('check') : folder ? glyph(folder) : fileGlyphFor(path)}
      </span>
      <TreeCaption name={name} folder={!!folder} />
    </>
  )
}
