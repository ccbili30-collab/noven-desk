/** Global appearance settings page hosted by the shared settings modal. */
import { Suspense, lazy, useId, useState, useSyncExternalStore } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import type { ObservableSnapshot } from 'noven-store'
import { SegmentedControl } from '../ui/primitives.tsx'
import { useCanvasLocation } from '../canvas/navigation.ts'
import type { NovenSubject } from '../arrangement.ts'
import type { ShellT } from '../locales.ts'

const AppearanceSection = lazy(() => import('./AppearanceSection.tsx').then(m => ({ default: m.AppearanceSection })))

interface Props {
  readonly subject: ObservableSnapshot<NovenSubject>
  readonly t: ShellT
  readonly current: ObservableSnapshot<DocumentOwner | undefined>
  readonly nativeHost?: boolean
}

/**
 * Render global appearance controls for the current project.
 * @param props - Localized translator and current scene owner.
 * @returns The global appearance page, or null while no project is selected.
 */
export function AppearanceSettingsSection({ t, current, subject, nativeHost = false }: Props) {
  const sessionId = useSyncExternalStore(current.subscribe, current.getSnapshot, current.getSnapshot)
  const canvas = useSyncExternalStore(subject.subscribe, subject.getSnapshot) === 'canvas'
  const where = useCanvasLocation(canvas ? sessionId : undefined)
  const [chosen, setChosen] = useState<string>()
  const id = useId()
  if (!sessionId) return null
  const project = { value: 'project', label: t('appearance.workspace'), path: undefined, objectId: undefined }
  const options = [
    project,
    ...(where?.room && where.roomId
      ? [{ value: 'room:' + where.roomId, label: t('appearance.room'), path: where.room, objectId: where.roomId }] : []),
    ...(where?.file && where.fileId
      ? [{ value: 'file:' + where.fileId, label: t('appearance.file'), path: where.file, objectId: where.fileId }] : []),
  ]
  const selected = options.find(o => o.value === chosen) ?? project
  return <>
    {options.length > 1 && <SegmentedControl id={id} label={t('appearance.applyTo')}
      value={selected.value} onChange={setChosen} options={options} />}
    <Suspense fallback={null}>
      <AppearanceSection key={JSON.stringify([sessionId, selected.value, selected.path])} sessionId={sessionId}
        nativeHost={nativeHost}
        {...(selected.path && selected.objectId ? { filePath: selected.path, objectId: selected.objectId } : {})} t={t} />
    </Suspense>
  </>
}
