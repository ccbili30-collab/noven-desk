/**
 * 我的 — 项目与作品。
 * @module noven-shell/client/pages/MeHome
 */
import { useEffect, useRef, useState } from 'react'
import { Button, Input, Modal, Menu, glyph } from '../ui/primitives.tsx'
import { removalItems, type ProjectAction } from '../ProjectRemoval.tsx'
import { InlineRename } from '../ui/interact.tsx'
import { ActionButton, actionItem } from '../ui/Actions.tsx'
import { observeComposition } from '../../controls/keyboard-composition.ts'
import { matchingProjects, projectLocations } from '../project-locations.ts'
import type { SnapshotSelectorHook } from 'noven-store'
import { fmt, type ShellT } from '../locales.ts'
import { projectIssue, type ProjectRow } from '../projects-api.ts'
import { injectLazyStyle } from '../style.ts'
import { ME_AND_SETTING_CSS } from '../styles/me-and-setting.ts'
import {
  getProfile,
  onProfileChange,
  profileAvatarUrl,
  readAvatarFile,
  setProfile,
  type Profile,
} from '../profile.ts'
import { useRetainedScroll } from '../ui/retain.ts'

injectLazyStyle('me-and-setting', ME_AND_SETTING_CSS)

interface Props {
  readonly t: ShellT
  readonly useProjects: SnapshotSelectorHook<readonly ProjectRow[]>
  readonly activeRoot: string | undefined
  readonly onOpenProject: (row: ProjectRow) => Promise<void>
  start(): void
  readonly remove: ProjectAction
  readonly onRenameProject: (root: string, title: string) => Promise<void>
}

const shortTime = (at?: string): string => {
  if (at === undefined) return ''
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()}`
}
function Editable({
  value,
  placeholder,
  className = '',
  hint,
  onCommit,
}: {
  readonly value: string
  readonly placeholder?: string
  readonly className?: string
  readonly hint?: string
  readonly onCommit: (next: string) => void
}) {
  const [editing, setEditing] = useState(false)
  if (editing)
    return (
      <InlineRename
        className={`nv-editable-input ${className}`}
        value={value}
        label={placeholder}
        allowEmpty
        onDone={(next) => {
          setEditing(false)
          if (next !== undefined) onCommit(next)
        }}
      />
    )
  return (
    <Button variant="plain" className={`nv-editable ${className}`} title={hint} onClick={() => setEditing(true)}>
      {value || <span className="nv-editable-ph">{placeholder}</span>}
    </Button>
  )
}

function ProfileDialog({
  t,
  open,
  profile,
  onClose,
}: {
  readonly t: ShellT
  readonly open: boolean
  readonly profile: Profile
  readonly onClose: () => void
}) {
  const [name, setName] = useState(profile.name)
  const [bio, setBio] = useState(profile.bio)
  const [avatar, setAvatar] = useState(profile.avatar)
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (open) {
      setName(profile.name)
      setBio(profile.bio)
      setAvatar(profile.avatar)
      setReading(false)
    }
  }, [open])
  const pickAvatar = (file?: File): void => {
    if (file === undefined) return
    setReading(true)
    setFailed(false)
    void readAvatarFile(file)
      .then(setAvatar)
      .catch(() => setFailed(true))
      .finally(() => setReading(false))
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('me.profile.dialog.title')}
      closeLabel={t('me.profile.close')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('me.profile.cancel')}
          </Button>
          <Button
            variant="accent"
            size="sm"
            disabled={reading}
            onClick={() => {
              setProfile({ name: name.trim(), bio: bio.trim(), avatar })
              onClose()
            }}
          >
            {t('editor.save')}
          </Button>
        </>
      }
    >
      <div className="nv-profedit">
        <div className="nv-profedit-field">
          <span className="nv-profedit-label">{t('me.profile.avatar')}</span>
          <div className="nv-profedit-portraitrow">
            <Button
              variant="plain"
              type="button"
              className="nv-profedit-portrait"
              title={t('me.profile.avatarUpload')}
              disabled={reading}
              aria-label={t('me.profile.avatarUpload')}
              onClick={() => fileRef.current?.click()}
            >
              {avatar === '' ? glyph('upload', 20) : <img src={profileAvatarUrl({ ...profile, avatar })} alt="" />}
            </Button>
            <div className="nv-profedit-portraitacts">
              {avatar !== '' && (
                <ActionButton
                  action="removeAvatar"
                  label={t('me.profile.avatarRemove')}
                  disabled={reading}
                  onClick={() => setAvatar('')}
                />
              )}
              {reading && <span role="status">{t('me.profile.avatarReading')}</span>}
              {failed && <span role="alert">{t('me.profile.avatarFailed')}</span>}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                pickAvatar(e.target.files?.[0])
                e.currentTarget.value = ''
              }}
            />
          </div>
        </div>
        <div className="nv-profedit-field">
          <span className="nv-profedit-label">{t('me.profile.name')}</span>
          <input
            aria-label={t('me.profile.name')}
            className="nv-profedit-input"
            value={name}
            data-modal-autofocus
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="nv-profedit-field">
          <span className="nv-profedit-label">{t('me.profile.bio')}</span>
          <textarea
            aria-label={t('me.profile.bio')}
            className="nv-profedit-input nv-profedit-area"
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  )
}

function RenameDialog({
  t,
  renameTarget,
  onCloseRename,
  onRename,
}: {
  readonly t: ShellT
  readonly renameTarget: ProjectRow | undefined
  readonly onCloseRename: () => void
  readonly onRename: (root: string, title: string) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>()
  useEffect(() => {
    setTitle(renameTarget?.title ?? '')
    setBusy(false)
    setError(undefined)
  }, [renameTarget])

  const commitRename = (): void => {
    if (renameTarget === undefined || title.trim() === '' || busy) return
    setBusy(true)
    setError(undefined)
    void onRename(renameTarget.root, title.trim())
      .then(onCloseRename)
      .catch((err) => setError(projectIssue(t, err)))
      .finally(() => setBusy(false))
  }
  const issue = error && (
    <p className="nv-me-deleteerror" role="alert">
      {error}
    </p>
  )

  return (
      <Modal
        open={renameTarget !== undefined}
        busy={busy}
        onClose={onCloseRename}
        title={t('me.home.renameTitle')}
        closeLabel={t('me.profile.close')}
      >
        <form className="nv-profedit" onSubmit={event => {
          event.preventDefault()
          commitRename()
        }}>
          <div className="nv-profedit-field">
            <input
              aria-label={t('me.home.renameTitle')}
              className="nv-profedit-input"
              value={title}
              data-modal-autofocus
              disabled={busy}
              onChange={(e) => {
                setError(undefined)
                setTitle(e.target.value)
              }}
            />
          </div>
          {issue}
          <div className="nv-profedit-field nv-projdlg-actions">
            <Button
              variant="accent"
              size="sm"
              disabled={busy || renameTarget === undefined || title.trim() === ''}
              type="submit"
            >
              {t('me.home.renameConfirm')}
            </Button>
          </div>
        </form>
      </Modal>
  )
}

function LibraryBox({
  t,
  row,
  location,
  active,
  onOpen,
  manage,
}: {
  t: ShellT
  row: ProjectRow
  location: string | undefined
  active: boolean
  onOpen: () => void
  manage: (action: string) => void
}) {
  const [open, setOpen] = useState(false)
  const updated = shortTime(row.updatedAt ?? row.addedAt)
  const hint = row.missing
    ? t('me.home.libraryMissing')
    : (location ?? (updated ? fmt(t, 'me.home.libraryUpdated', { time: updated }) : ''))
  return (
    <div className="nv-me-libbox" data-open={open || undefined}>
      <Button
        variant="plain"
        className="nv-me-libbox-hit"
        disabled={row.missing}
        aria-current={active || undefined}
        title={row.root}
        onClick={onOpen}
      >
        <span className="nv-me-folder">{glyph(row.missing ? 'alert' : 'folder', 20)}</span>
        <span className="nv-me-libbody">
          <strong>{row.title}</strong>
          {hint && <small>{hint}</small>}
        </span>
      </Button>
      {!row.misc && (
        <Menu
          className="nv-me-tools"
          open={open}
          portal
          compact
          autoFocus
          align="end"
          anchor={
            <ActionButton
              action="more"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            />
          }
          items={[
            actionItem('renameProject', { disabled: row.missing }),
            ...removalItems(row),
          ]}
          onClose={() => setOpen(false)}
          onSelect={(id) => {
            setOpen(false)
            manage(id)
          }}
        />
      )}
    </div>
  )
}

export function MeHome(p: Props) {
  const { t, onRenameProject } = p
  const projects = p.useProjects((s) => s)
  const locations = projectLocations(projects)
  const system = projects.filter((row) => row.misc)
  const [query, setQuery] = useState('')
  const composition = useRef<ReturnType<typeof observeComposition>>()
  useEffect(() => {
    const input = observeComposition(document)
    composition.current = input
    return () => input.dispose()
  }, [])
  const all = projects.filter((row) => !row.misc)
  const personal = matchingProjects(all,query)
  const [profile, setLocalProfile] = useState(getProfile)
  const [profileOpen, setProfileOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<ProjectRow | undefined>()
  const pageRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => onProfileChange(() => setLocalProfile(getProfile())), [])
  useRetainedScroll(pageRef, 'noven-me')
  function manage(action: string, row: ProjectRow) {
    if (action === 'renameProject') setRenameTarget(row)
    else p.remove(action, row)
  }
  function shelf(rows: ProjectRow[]) {
    return (
      <div className="nv-me-shelf">
        {rows.map((row) => (
          <LibraryBox
            key={row.id ?? row.root}
            t={t}
            row={row}
            location={locations.get(row.root)}
            active={row.root === p.activeRoot}
            onOpen={() => void p.onOpenProject(row)}
            manage={(action) => manage(action, row)}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="nv-page nv-mehome" ref={pageRef}>
      <div className="nv-inner nv-meinner">
        <div className="nv-mehead">
          <header className="nv-me-profile">
            <Button
              variant="plain"
              type="button"
              className="nv-me-avatar"
              aria-label={t('me.profile.avatarHint')}
              onClick={() => setProfileOpen(true)}
            >
              {profile.avatar === '' ? (
                <span>{profile.name.trim().slice(0, 1) || t('me.profile.avatarFallback')}</span>
              ) : (
                <img src={profileAvatarUrl(profile)} alt="" />
              )}
            </Button>
            <div className="nv-me-profile-body">
              <Editable
                className="nv-me-name"
                value={profile.name}
                placeholder={t('me.profile.name')}
                hint={t('me.profile.editHint')}
                onCommit={(name) => setProfile({ name })}
              />
              <Editable
                className="nv-me-bio"
                value={profile.bio}
                placeholder={t('me.profile.bio')}
                hint={t('me.profile.editHint')}
                onCommit={(bio) => setProfile({ bio })}
              />
            </div>
            <ActionButton action="editProfile" hit={32} onClick={() => setProfileOpen(true)} />
          </header>
        </div>
        <section aria-labelledby="nv-me-library-title">
          <header className="nv-me-heading">
            <h2 id="nv-me-library-title">{t('me.tab.library')}</h2>
            <span aria-live="polite">{personal.length}</span>
            {(all.length>1 || query) && <Input className="nv-project-search" type="search" icon={glyph('search')}
              aria-label={t('me.home.searchProjects')} placeholder={t('me.home.searchProjects')}
              value={query} onChange={event=>setQuery(event.currentTarget.value)}
              onKeyDown={event=>{
                if (composition.current?.guards(event.nativeEvent)) return
                if (event.key==='Escape' && query) { event.stopPropagation();setQuery('') }
                if (event.key==='Enter' && personal.length===1 && !personal[0]!.missing && !event.repeat) {
                  event.preventDefault()
                  void p.onOpenProject(personal[0]!)
                }
              }}/>}
            <ActionButton action="createProject" hit={32} onClick={p.start} />
          </header>
          {query.trim() && !personal.length ? <p className="nv-project-empty">{t('me.home.noMatch')}</p> : shelf(personal)}
        </section>
        {!!system.length && (
          <section aria-labelledby="nv-me-system-title">
            <header className="nv-me-heading">
              <h2 id="nv-me-system-title">{t('me.home.system')}</h2>
            </header>
            {shelf(system)}
          </section>
        )}
      </div>
      {profileOpen && <ProfileDialog t={t} open profile={profile} onClose={() => setProfileOpen(false)} />}
      <RenameDialog
        t={t}
        renameTarget={renameTarget}
        onCloseRename={() => setRenameTarget(undefined)}
        onRename={onRenameProject}
      />
    </div>
  )
}
