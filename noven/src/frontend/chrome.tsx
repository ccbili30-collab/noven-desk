/** Shared auxiliary-content commands rendered inside the owning content column's Chrome row. */
import { useSyncExternalStore, type ReactNode } from 'react'
import type { SnapshotSelectorHook } from 'noven-store'
import type { ObservableSnapshot } from 'noven-store'
import type { FrameFoldState } from 'noven-interface'
import { Button, Icon } from './ui/primitives.tsx'
import type { NovenSubject } from './arrangement.ts'
import type { ShellT } from './locales.ts'

/**
 * Render the one button specification shared by every auxiliary fold and recovery action.
 * @param props - Whether this is recovery, its localized label, and the command callback.
 * @returns A 28px content-Chrome icon button.
 */
export function AuxiliaryFoldButton({ reveal, label, pillLabel = false, onClick }: {
  readonly reveal: boolean
  readonly label: string
  readonly pillLabel?: boolean
  readonly onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={pillLabel ? 'nv-chrome-icon-button nv-chrome-pill-button' : 'nv-chrome-icon-button'}
      data-chrome-command={reveal ? 'reveal-auxiliary' : 'fold-auxiliary'}
      data-side-fold
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {pillLabel ? <span>{label}</span> : <Icon name="side" size={16} />}
    </Button>
  )
}

/**
 * Place the Conversation's fold or recovery command in its real trailing slot.
 * One switch, one rule: Agent shows "expand canvas" whenever the canvas is
 * folded (blank sessions included); handcraft shows "fold conversation" while
 * the auxiliary Conversation is expanded. The opposite state's button lives in
 * the canvas strip.
 * @param props - Subject, fold snapshot, locale, and shared actions.
 * @returns The shared button when the current arrangement needs it, otherwise null.
 */
export function ConversationAuxiliaryChrome({ t, subject, useFrameFoldState, revealAuxiliary, setAuxiliaryCollapsed, navigation }: {
  readonly t: ShellT
  readonly subject: ObservableSnapshot<NovenSubject>
  readonly useFrameFoldState?: SnapshotSelectorHook<FrameFoldState>
  readonly revealAuxiliary: () => void
  readonly setAuxiliaryCollapsed: (collapsed: boolean) => void
  readonly navigation?: ReactNode
}) {
  const current = useSyncExternalStore(subject.subscribe, subject.getSnapshot)
  const collapsed = useFrameFoldState?.(state => state.auxiliaryCollapsed) ?? false
  // Agent: the conversation is primary; it carries the button only while the canvas is folded.
  if (current === 'conversation' && !collapsed) return null
  // Handcraft: the conversation is auxiliary; folded, its expand button lives on the canvas.
  if (current === 'canvas' && collapsed) return null
  const reveal = current === 'conversation'
  return (
    <>
      {!reveal && navigation}
      <AuxiliaryFoldButton
        reveal={reveal}
        label={reveal ? t('chrome.expandCanvas') : t('chrome.collapseConversation')}
        onClick={reveal ? revealAuxiliary : () => { setAuxiliaryCollapsed(true) }}
      />
    </>
  )
}
