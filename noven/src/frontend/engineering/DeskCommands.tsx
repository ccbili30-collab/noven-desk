import { useContext, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectCommands, Recipe } from 'noven-protocol'
import type { SpatialHostPayload } from '../canvas/spatial-bridge.ts'
import { Button, Modal } from '../ui/primitives.tsx'
import { client, openPreview, type Call } from './api.ts'
import { labels as l, message } from './locales.ts'
import { DeskActivity } from './desk-context.ts'
import { LaunchSticker } from './LaunchSticker.tsx'
import './review.css'

type Props = {
  root: string
  frame: RefObject<HTMLIFrameElement | null>
  board: SpatialHostPayload
  revision: unknown
  open: (path: string, title?: string, fileId?: string) => void
}
type Placement = { node: HTMLElement; path: string; id: string; source: string }

// The frame moves and reuses nodes while the host owns the actual file and the native window key.
function usePlacements({ frame, board }: Props) {
  const [list, update] = useState<Placement[]>([])
  useLayoutEffect(() => {
    const doc = frame.current?.contentDocument
    if (!doc) return
    const collect = () => {
      const next: Placement[] = []
      for (const node of doc.querySelectorAll<HTMLElement>('.sticker[data-role="action"]:not(.morph-out)')) {
        const { sourcePath: path, id, sourceId: source } = node.dataset
        if (id && path && source && board.observed?.[path] === source) next.push({ node, id, path, source })
      }
      update((old) =>
        old.length === next.length &&
        old.every(
          (p, i) =>
            p.node === next[i]?.node &&
            p.id === next[i]?.id &&
            p.path === next[i]?.path &&
            p.source === next[i]?.source,
        )
          ? old
          : next,
      )
    }
    collect()
    doc.addEventListener('noven-board-changed', collect)
    return () => doc.removeEventListener('noven-board-changed', collect)
  }, [frame, board.observed])
  return list
}

async function readCommands(api: Call, paths: string[], signal: AbortSignal) {
  const files = new Map<string, Recipe[]>()
  let tree = ''
  for (let i = 0; i < paths.length; i += 64) {
    const batch = await api<ProjectCommands>({ op: 'commands', paths: paths.slice(i, i + 64) }, signal)
    if (tree && tree !== batch.tree) throw new Error('stale')
    tree = batch.tree
    for (const item of batch.items) {
      const group = files.get(item.path)
      if (group) group.push(item)
      else files.set(item.path, [item])
    }
  }
  return { tree, files }
}

type Review = { at: Placement; item: Recipe; tree: string }
export function DeskCommands(props: Props) {
  const { root, open, revision } = props
  const activity = useContext(DeskActivity)
  const api = useMemo(() => client(root), [root])
  const list = usePlacements(props)
  const [catalog, update] = useState<Awaited<ReturnType<typeof readCommands>>>()
  const [review, prompt] = useState<Review>()
  const [error, fail] = useState('')
  const [pending, busy] = useState(false)
  const [retry, reload] = useState(0)
  useEffect(() => {
    if (!list.length) return
    const controller = new AbortController()
    const paths = [...new Set(list.map((p) => p.path))]
    void readCommands(api, paths, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) update(result)
      },
      () => {
        if (!controller.signal.aborted) update(undefined)
      },
    )
    return () => controller.abort()
  }, [list, api, revision, retry, activity?.revision])

  if (!activity || !catalog) return null
  const current = ({ node, id, path, source }: Placement) =>
    node.isConnected &&
    node.dataset.id === id &&
    node.dataset.sourceId === source &&
    node.dataset.sourcePath === path &&
    props.board.observed?.[path] === source
  const execute = async (action: () => Promise<unknown>) => {
    if (pending) return
    busy(true)
    try {
      await action()
      prompt(undefined)
    } catch (e) {
      fail(message(e))
      reload((n) => n + 1)
    } finally {
      busy(false)
      activity.refresh()
    }
  }
  const launch = ({ at, tree, item }: Review) =>
    execute(async () => {
      if (!current(at)) throw new Error('changed')
      await api({
        op: 'launch',
        tree,
        path: item.path,
        key: item.key,
        stamp: item.stamp,
        requestId: crypto.randomUUID(),
      })
    })
  const close = () => {
    if (!pending) {
      prompt(undefined)
      fail('')
    }
  }
  return (
    <>
      {list.map((at) => {
        if (!current(at)) return null
        const items = catalog.files.get(at.path)?.filter((item) => item.fileId === at.source) ?? []
        const runs = activity.entries.filter(
          (run) =>
            (run.tree === catalog.tree || run.via) && run.entry.path === at.path && run.entry.fileId === at.source,
        )
        return createPortal(
          <LaunchSticker
            titleSlot={at.node.querySelector<HTMLElement>('.st-head .st-tw')}
            items={items}
            runs={runs}
            busy={pending}
            edit={() => {
              if (current(at)) open(at.path, undefined, at.source)
            }}
            review={(item) => {
              if (current(at)) prompt({ item, at, tree: catalog.tree })
            }}
            stop={(id) => void execute(() => api({ op: 'stop', id }))}
            show={(run) => activity.show({ root: run.via ?? root, tree: run.tree, id: run.id })}
            preview={(id) => void execute(() => openPreview(api, id, root, runs.find(run=>run.id===id)?.tree))}
          />,
          at.node,
          at.id + ':' + at.source,
        )
      })}
      {(review || error) && (
        <Modal busy={pending}
          open
          className="nv-run-review"
          title={l.reviewFile}
          onClose={close}
          closeLabel={l.dismiss}
          footer={
            <>
              <Button disabled={pending} onClick={close}>
                {error ? l.dismiss : l.cancel}
              </Button>
              {review && !error && (
                <Button variant="primary" disabled={pending} onClick={() => void launch(review)}>
                  {l.confirmRun}
                </Button>
              )}
            </>
          }
        >
          {review && (
            <div className="nv-run-description">
              <b>{review.item.path}</b>
              <code>{review.item.command}</code>
              {review.item.detail && <code>{review.item.detail}</code>}
              <p>{l.trust}</p>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  )
}
