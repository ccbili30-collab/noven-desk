import { useEffect, useSyncExternalStore } from 'react'
import { parentDir, workspaceIndex, type WorkspaceSnapshot } from 'noven-ledger/workspace-model'
import { duration } from '../../controls/motion/timing.ts'
import { projectLocations } from '../project-locations.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { command } from '../ui/action-locales.ts'
import { useArmedPress } from '../ui/interact.tsx'
import { Button, Modal, glyph, Tooltip } from '../ui/primitives.tsx'
import { spatialRuntime } from './spatial-runtime.ts'

const listen = (update: () => void) => spatialRuntime.subscribe(update)
const snapshot = () => spatialRuntime.getSnapshot()
export type Navigate = (
  room: string | null,
  command: { type: string; stickerId: string; runId: string; floating: boolean },
) => void

type Props = {
  frame: HTMLIFrameElement
  tree: WorkspaceSnapshot | undefined
  room: string | null
  navigate: Navigate
  close(): void
}

/** [设计意图] 采样刷新不重建整行。批量确认只对刚看过的那组运行编号有效。
 * 正常回到该贴纸所在桌面。从桌面收起的原件只能临时悬浮，避免为找回运行状态改动用户的摆放。 */
export function PlayerDialog({ frame, tree, room, navigate, close }: Props) {
  const { running } = useSyncExternalStore(listen, snapshot)
  const { armed, press } = useArmedPress()
  const index = workspaceIndex(tree)
  const items = running.flatMap((item) => {
    const player = frame.contentDocument?.querySelector<HTMLElement>('[data-run-id="' + CSS.escape(item.id) + '"]')
    if (!player?.dataset.id) return []
    const { scope, sourceCap, sourceStickerId, sourceFileId, id, sourcePath } = player.dataset
    const entry = id === sourceStickerId && sourcePath ? index.byPath.get(sourcePath) : undefined
    const original = entry?.fileId === sourceFileId ? entry : undefined
    const desk = original ? index.deskOwner(parentDir(original.path)) || null : scope?.startsWith('dir:') ? scope.slice(4) : null
    const reachable = original
      ? !original.treeOnly && index.canTogglePlacement(original.path)
      : desk
        ? index.desks(desk).some((row) => 'dir-' + row.path === sourceCap)
        : sourceCap === 'workspace-board'
    const floating = player.inert && !reachable
    const root = original?.path || [desk, sourcePath || item.title].filter(Boolean).join('/')
    return [{ ...item, root, desk, player, floating, stickerId: id }]
  })
  const locations = projectLocations(items)
  const batch = JSON.stringify(items.map((item) => item.id))
  const confirm = armed === batch
  useEffect(() => {
    if (!items.length) close()
  }, [items.length, close])
  if (!items.length) return null
  const focus = (item: (typeof items)[number]) => {
    const { player, id, stickerId, floating, desk } = item
    close()
    if (!player.isConnected) return
    if (player.inert) {
      navigate(floating ? room : desk, { type: 'NOVEN_SPATIAL_FOCUS_STICKER', stickerId, runId: id, floating })
      return
    }
    player.scrollIntoView({ block: 'nearest' })
    player.focus({ preventScroll: true })
    spatialRuntime.focusSticker(id)
  }
  return (
    <Modal
      open
      title={command('running').label}
      className="nv-live-list"
      closeLabel={command('close').label}
      onClose={close}
      footer={
        items.length > 1 ? (
          <Button
            variant={confirm ? 'danger' : 'ghost'}
            onClick={() => {
              if (!press(batch)) return
              for (const item of items) spatialRuntime.stopSticker(item.id)
            }}
          >
            {command(confirm ? 'confirmStopAll' : 'stopAll').label}
          </Button>
        ) : undefined
      }
    >
      {items.map((item) => {
        const location = locations.get(item.root)
        const name = location ? item.title + ' · ' + location : item.title
        const load =
          item.loadLevel === 'normal' ? undefined : command(item.loadLevel === 'warn' ? 'loadWarn' : 'loadHigh')
        const action = command(item.floating ? 'revealLive' : 'onDesk')
        const label = action.label + ' ' + name
        return (
          <div className="nv-player" key={item.id}>
            <Tooltip side="top" portal label={label} delayMs={duration.hint}>
              <Button
                variant="plain"
                className="nv-player-name"
                aria-label={item.floating ? label : name}
                aria-description={load?.label}
                onClick={() => focus(item)}
              >
                <span className="nv-player-mark" aria-hidden="true">
                  {item.floating ? glyph(action.icon) : <i />}
                </span>
                <span className="nv-caption">{item.title}</span>
                {location && <small className="nv-caption">{location}</small>}
                {load && (
                  <small className="nv-player-warn" data-load={item.loadLevel}>
                    {glyph(load.icon)}
                    {load.label}
                  </small>
                )}
              </Button>
            </Tooltip>
            <ActionButton
              action="stopPage"
              label={command('stopPage').label + ' ' + name}
              onClick={() => spatialRuntime.stopSticker(item.id)}
            />
          </div>
        )
      })}
    </Modal>
  )
}
