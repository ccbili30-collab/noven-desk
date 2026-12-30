import type { ChatSurface } from './placement.ts'
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { AssistantChoice, WorkspaceReference } from 'noven-protocol'
import type { Caret } from './draft-address.ts'
import type { Desk } from '../desk.ts'
import { ChatFrame, type Navigation } from './ChatFrame.tsx'
import { Library } from './Library.tsx'
import { saved } from './memory.ts'
import type { Address, Inbox } from './inbox.ts'
import { LocalThread } from './LocalThread.tsx'
import { OriginalThread } from './Original.tsx'

export interface ThreadProps {
  queued: Map<string, WorkspaceReference[]>
  caret: Caret
  desk: Desk
  root: string
  scope: string
  point: { text: string } | undefined
  clearPoint(): void
  refs: WorkspaceReference[]
  pin: Dispatch<SetStateAction<WorkspaceReference[]>>
  navigation: Navigation
}
interface Props extends Omit<ThreadProps, 'navigation'> {
  assigned(id:string): void
  surface:ChatSurface
  inbox: Inbox
  title: string
  providers: AssistantChoice[]
  close(): void
  manage(): void
}

/** [设计意图] 项目记录只记地址，不迁移会话。每个地址独立挂载、卸载和收取回执，
 * 即使旧请求晚到，也没有机会替换下一条对话的正文、输入框或执行者。 */
export function Panel({ title, inbox, providers, close, manage, surface, assigned, ...props }: Props) {
  const { root, point, refs } = props
  const { active, links, tasks, notice, linked: chat } = inbox
  const [page, view] = useState<'history' | 'discover' | 'thread'>('thread')
  useEffect(() => {
    if (point || refs.length) view('thread')
  }, [point, refs])
  function select(address: Address) {
    inbox.select(address)
    view('thread')
  }
  const pending = tasks.find((task) => task.waiting && (active.kind !== 'local' || task.id !== active.id))
  const navigation: Navigation = {
    notice, surface,
    ...(pending && { attention: { title: pending.title, open: () => select({ kind: 'local', id: pending.id }) } }),
    showHistory: () => view('history'),
    create: () => select({ kind: 'local', id: '' }),
    discover: () => view('discover'),
    close,
    manage,
  }
  if (page !== 'thread')
    return (
      <Library
        key={page}
        root={root}
        active={active}
        navigation={navigation}
        discover={page === 'discover'}
        links={links}
        tasks={tasks}
        select={select}
        back={() => view(page === 'discover' ? 'history' : 'thread')}
        update={inbox.update}
      />
    )
  if (chat) return <OriginalThread key={chat.id} {...props} chat={chat} navigation={navigation} onLink={(links, id) => {
    inbox.update(links)
    select({ kind:'linked', id })
  }} />
  return (
    <LocalThread
      key={active.id}
      {...props}
      id={active.id}
      title={title}
      providers={providers}
      navigation={navigation}
      created={(id) => {
        assigned(id)
        const selected=saved(props.scope+'.address')
        if(!selected || selected==='local:') inbox.select({ kind:'local', id })
      }}
    />
  )
}
