import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { duration } from '../../controls/motion/timing.ts'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import { createSnapshotStore } from 'noven-store'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import type { Desk } from '../desk.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { Button, glyph } from '../ui/primitives.tsx'
import { destinations, workOn } from './work-targets.ts'
import { studioCopy as copy } from './words.ts'
import { changesInContext, amendment, type Phrase } from './change-fragment.ts'
import { markOriginal } from './mark-original.ts'
import type { nativeRoom } from './native-room.ts'

type Room = ReturnType<typeof nativeRoom>
const empty = createSnapshotStore<StudioActivity | null>(null)
const dark=createSnapshotStore<number>(Infinity)
const hiddenView = createSnapshotStore({ following:false, visible: false, compact: false, waiting: false })
type Scene = {
  targets: ReturnType<typeof destinations>
  contacts: ReturnType<typeof destinations>
  activity: StudioActivity
  review: () => void
  stop: () => void
  dismiss: () => void
  dismissed: boolean
  promptInView: boolean
}
export const WorkScene = createContext<Scene | null>(null)

/** One verified destination set for the tree, live sticker and open document. */
export function WorkSurface({
  room,
  desk,
  root,
  children,
}: {
  room: Room | undefined
  desk: Desk
  root: string | undefined
  children: ReactNode
}) {
  const stream = room?.activity.current ?? empty
  const activity = useSyncExternalStore(stream.subscribe, stream.getSnapshot)
  const view = room?.view ?? hiddenView
  const { visible, compact, waiting, following } = useSyncExternalStore(view.subscribe, view.getSnapshot)
  const [expiry, refresh] = useState(0)
  const display=room?.display ?? dark
  const start = useSyncExternalStore(display.subscribe,display.getSnapshot)
  useEffect(() => {
    if (!activity) return
    const now = Date.now()
    const times = [activity.work.read?.at ?? 0, ...activity.work.edits.map((e) => e.at)]
    const next = Math.min(...times.filter((at) => at >= start && at + duration.mist > now))
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => refresh((at) => at + 1), next + duration.mist - now + 1)
    return () => clearTimeout(timer)
  }, [activity, expiry, start])
  const tree = desk.tree.hooks.tree
  const inventory = useSyncExternalStore(tree.subscribe, tree.getSnapshot)
  const [hidden, hide] = useState('')
  const scene = useMemo<Scene | null>(() => {
    if (!room || !activity || activity.root !== root || !inventory || inventory.scope !== root) return null
    const { work } = activity
    const key = JSON.stringify([root, activity.session, work.turn])
    const dismissed = hidden === key && !work.working && !work.waiting
    const since = Math.max(start - 1, Date.now() - duration.mist)
    const contacts = (dismissed && !work.problem) || !Number.isFinite(start) ? new Map() : destinations(work, workspaceIndex(inventory).byPath, since)
    return {
      activity,
      contacts,
      targets: following ? new Map() : contacts,
      promptInView: waiting && (visible || compact),
      stop: () => room.act('stop', activity),
      review: () => room.act(visible?'show':'write', activity),
      dismissed,
      dismiss: () => hide(key),
    }
  }, [activity, inventory, root, hidden, room, expiry, start, visible, compact, waiting, following])
  return <WorkScene.Provider value={scene}>{children}</WorkScene.Provider>
}

export function useWorkLight(path: string, folded = true) {
  const target = useContext(WorkScene)?.targets.get(path)
  return target && (target.path === path || folded) ? target.light : undefined
}

/** Keep the user's editor mounted and selection intact. A suggestion is never editor content. */
export function ManuscriptChange({ path }: { path: string }) {
  const scene = useContext(WorkScene)
  const target = scene?.targets.get(path)
  const [closed, setClosed] = useState('')
  if (!target || target.path !== path || !scene) return null
  const { work } = scene.activity
  const { step, waiting } = workOn(work, target)
  const confirmed = work.edits.find((row) => row.path === path)
  const edit = step ? step.proposals?.find((row) => row.path === path) : confirmed
  const key = JSON.stringify([scene.activity.session, work.turn, path, step?.id ?? confirmed?.id])
  if (key === closed || target.light === 'seen' || (!step && !edit?.lines.length)) return null
  const label = waiting ? copy.allow : step ? copy[step.action] : copy.changed
  const live = !!step && (!work.waiting || waiting)
  return (
    <Amendment
      key={key}
      label={label}
      live={live}
      pending={!!step}
      lines={changesInContext(edit?.lines ?? [])}
      clipped={!!edit?.clipped}
    >
      {waiting && !scene.promptInView && (
        <Button size="sm" variant="outline" onClick={scene.review}>
          {copy.review}
        </Button>
      )}
      {live && work.canStop && !scene.promptInView && <ActionButton action="stop" onClick={scene.stop} />}
      {!step && <ActionButton action="close" label={copy.dismiss} onClick={() => setClosed(key)} />}
    </Amendment>
  )
}

function Amendment({
  label,
  live,
  pending,
  lines,
  clipped,
  children,
}: {
  label: string
  live: boolean
  pending: boolean
  lines: Phrase[]
  clipped: boolean
  children: ReactNode
}) {
  const surface = useRef<HTMLElement>(null)
  const jump = useRef<(() => void) | undefined>(undefined)
  const [located, locate] = useState(false)
  /* [设计意图] 写入前作者要知道会改什么。保存后由原文标出变化，
     上方只留定位入口，避免同一段文字挤走正文。预览不能混入编辑器。 */
  const pair = pending ? amendment(lines) : undefined
  const parts = lines.filter((line) => line.kind === (pending ? 'del' : 'add'))
  const first = parts[0] ?? lines.find((row) => row.kind === 'del' || row.kind === 'add')
  const caption = first?.line ? copy.line.replace('{n}', String(first.line)) : ''
  useLayoutEffect(() => {
    jump.current = undefined
    locate(false)
    if (!surface.current) return
    return markOriginal(surface.current, parts, (go) => {
      jump.current = go
      locate(!!go)
    })
  }, [lines, pending])
  return (
    <section ref={surface} className="nv-writing" data-live={live} aria-label={label}>
      <header>
        {glyph('assistant')}
        <strong>{label}</strong>
        {caption &&
          (located ? (
            <Button className="nv-jump" size="sm" variant="ghost" onClick={() => jump.current?.()}>
              {caption}
            </Button>
          ) : (
            <small>{caption}</small>
          ))}
        {pair && (
          <span className="nv-word-pair">
            <del>{pair[0].text}</del>
            <span aria-hidden="true">→</span>
            <ins>{pair[1].text}</ins>
          </span>
        )}
        {clipped && <small>{copy.more}</small>}
        <span className="nv-writing-actions">{children}</span>
      </header>
      {pending && !pair && lines.length > 0 && (
        <div className="nv-writing-lines" tabIndex={0}>
          {lines
            .filter((line) => line.kind !== 'context')
            .map((line, i) => (
              <div key={i} data-line={line.kind}>
                {line.kind === 'gap' ? (
                  '…'
                ) : (
                  <>
                    {line.before}
                    <mark>{line.text || ' '}</mark>
                    {line.after}
                  </>
                )}
              </div>
            ))}
        </div>
      )}
    </section>
  )
}
