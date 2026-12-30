import {
  memo,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { Comparison, Compare, Quote, useComparison } from './Comparison.tsx'
import { ThreadActions } from './ChatFrame.tsx'
import { FindBar } from './FindBar.tsx'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import type { Desk } from '../desk.ts'
import {ActionButton} from '../ui/Actions.tsx'
import { Button, CopyButton, MarkdownDelegateProvider, Icon } from '../ui/primitives.tsx'
import { MarkdownText } from '../ui/markdown.ts'
import { notifyUndo } from '../ui/interact.tsx'
import { words as t } from './words.ts'
import { MessageRail } from './MessageRail.tsx'
import { useReading } from './reading.ts'
import './transcript.css'

/** Both histories use the same viewport and the same checked project-file opener. */
export function Transcript({
  desk,
  directory,
  children,
  limited,
  empty,
  status,
}: {
  desk: Desk
  directory: string
  children: ReactElement[]
  limited?: boolean | undefined
  empty?: ReactNode
  status?: ReactNode
}) {
  const { viewport, column, detached, jump, detach } = useReading()
  const { finding, hideFind, revealDocument } = useContext(ThreadActions)
  const {pin,control} = useComparison(children)
  const [size, setSize] = useState(36)
  // Grow the tail while the reader is detached. Never splice old host pages into a new history.
  const prior = useRef<{ first: ReactElement['key']; size: number }>()
  const anchor = useRef<{ node: Element; top: number }>()
  const previous = prior.current
  const kept = detached && previous ? children.findIndex((child) => child.key === previous.first) : -1
  const start = Math.max(0, kept >= 0 && previous ? kept - (size - previous.size) : children.length - size)
  useLayoutEffect(() => {
    const first = children[start]
    prior.current = first && { first: first.key, size }
    const mark = anchor.current
    if (mark?.node.isConnected && viewport.current) {
      viewport.current.scrollTop += mark.node.getBoundingClientRect().top - mark.top
    }
    anchor.current = undefined
  })
  const openFile = useCallback(
    (address: string) => {
      const root = desk.projectFocus.getSnapshot()?.root
      const snapshot = desk.tree.hooks.tree.getSnapshot()
      const path = address.startsWith('/') ? address : directory + '/' + address.replace(/^\.\//, '')
      const relative = root && path.startsWith(root + '/') ? path.slice(root.length + 1) : ''
      const item = workspaceIndex(snapshot).byPath.get(relative)
      if (!root || snapshot?.scope !== root || !item || item.dir || item.hidden || !item.fileId) {
        notifyUndo({ text: t.notInProject })
        return
      }
      desk.tree.openDoc(item.path, item.title, item.fileId)
      revealDocument()
    },
    [desk, directory, revealDocument],
  )
  return (
    <>
      {finding && (
        <FindBar
          column={column}
          close={hideFind}
          detach={detach}
          more={() => setSize((n) => Math.max(n, 180))}
          partial={!!limited || start > 0}
        />
      )}
      <MarkdownDelegateProvider openFile={openFile}>
      <div className="nv-reading">
        {pin && <Comparison key={pin.id} text={pin.text} close={()=>{
          control.set(undefined)
          viewport.current?.focus({preventScroll:true})
        }}/>}
        <div className="nv-log-window">
        <div className="nv-chat-log" role="log" aria-label={t.chatLog} ref={viewport} tabIndex={0}>
          <div className="nv-chat-column" ref={column}>
            {start > 0 ? (
              <Button
                size="sm"
                onClick={(event) => {
                  const node = event.currentTarget.nextElementSibling
                  if (node) anchor.current = { node, top: node.getBoundingClientRect().top }
                  setSize((n) => n + 36)
                }}
              >
                {t.earlier}
              </Button>
            ) : (
              limited && <small className="nv-chat-edge">{t.partial}</small>
            )}
            <Compare.Provider value={control}>
              {children.length ? children.slice(start) : empty}
            </Compare.Provider>
            {status}
          </div>
        </div>
        <MessageRail viewport={viewport} column={column} detach={detach}
          revision={JSON.stringify(children.slice(start).filter(row=>row.props.role==='user').map(row=>row.key))}/>
        {detached && (
          <Button
            className="nv-chat-jump"
            size="sm"
            aria-label={t.latest}
            title={t.latest}
            onClick={() => jump.current()}
          >
            <Icon name="down" size={18} />
          </Button>
        )}
        </div>
      </div>
      </MarkdownDelegateProvider>
    </>
  )
}

/** Assistant prose renders as Markdown. User input always remains literal and selectable. */
export const Reply = memo(function Reply({
  role,
  compareKey,
  text,
  children,
  pending,
}: {
  role: string
  compareKey?: string | undefined
  text: string
  children?: ReactNode
  pending?: boolean
}) {
  const compare = useContext(Compare)
  const pinned = !!compareKey && compare.id === compareKey
  const answer = role === 'assistant'
  const label = answer ? t.copyAnswer : t.copyMessage
  const { quote } = useContext(ThreadActions)
  const quoteLabel = answer ? t.quoteAnswer : t.quoteMessage
  return (
    <article data-reply={role}>
      <div className="nv-reply-body" dir="auto">
        {answer ? <MarkdownText text={text} /> : text}
        {children}
      </div>
      {text && !pending && role !== 'receipt' && (
        <div className="nv-reply-actions">
          <CopyButton text={text} label={label} copied={t.copied} failed={t.copyFailed} />
          {quote && (answer || role === 'user') && (
            <Quote text={text} label={quoteLabel} quote={quote}/>
          )}
          {answer && compareKey && (
            <ActionButton action="compareReply" aria-pressed={pinned} label={pinned?t.stopCompare:t.compare}
              onClick={()=>compare.set(pinned ? undefined : {id:compareKey,text})}/>
          )}
        </div>
      )}
    </article>
  )
})
