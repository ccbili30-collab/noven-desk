import { composeKey, type HistoryEntry } from './composer-input.ts'
import { useMentions } from './Mentions.tsx'
import type { NativeChatRecallPosition } from './orca/native-chat-sent-prompt-history.ts'
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { observeComposition } from '../../controls/keyboard-composition.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { ReferencePicker,useReferenceDrop,type DraftContext } from './ReferencePicker.tsx'
import { Button, glyph } from '../ui/primitives.tsx'
import { words as t } from './words.ts'
import './composer.css'

export function quoteTo(input: RefObject<HTMLTextAreaElement>, edit: (text: string) => void) {
  return (text: string) => {
    const field = input.current
    if (!field || field.readOnly) return
    const prefix = field.value ? field.value + '\n\n' : ''
    const next =
      prefix +
      text
        .split('\n')
        .map((line) => '> ' + line)
        .join('\n') +
      '\n\n'
    edit(next)
    field.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      if (field.value === next) {
        field.setSelectionRange(next.length, next.length)
        field.scrollTop = field.scrollHeight
      }
    })
  }
}

interface Compose {
  history?:readonly HistoryEntry[]|undefined
  source?:DraftContext|undefined
  value: string
  edit(value: string): void
  send(steer: boolean): void
  disabled: boolean
  sending: boolean
  busy: boolean
  activity?:string|undefined
  stop?: (() => void) | undefined
  steer?: boolean
  limit: number
  extraLength?: number
  label: string
  input: RefObject<HTMLTextAreaElement>
  above?: ReactNode
  contextLine?: ReactNode
  children: ReactNode
}

export function Composer({context,allowReferences,...props}:Compose & {context:DraftContext;allowReferences:boolean}){
  const surface=useRef<HTMLDivElement>(null)
  useReferenceDrop(surface,context,allowReferences&&!props.sending)
  return <ComposerSurface {...props} source={allowReferences&&!props.sending ? context : undefined} surface={surface} caret={context.caret} attach={
    <ReferencePicker context={context} enabled={allowReferences} disabled={props.sending} field={props.input}/>
  }/>
}

/** Send on an intentional, unmodified Enter only. Let the OS finish composed words. */
export function ComposerSurface({
  surface,caret,attach,source,history,
  value,
  edit,
  send,
  disabled,
  sending,
  busy,
  stop,
  steer,
  activity,
  label,
  input,
  children,
  above,
  contextLine,
  limit,
  extraLength = 0,
}: Compose & {surface?:RefObject<HTMLDivElement>;caret:DraftContext['caret'];attach:ReactNode}) {
  const field = input
  const recall = useRef<NativeChatRecallPosition|null>(null)
  const mention = useMentions(source, input, value, edit)
  useEffect(()=>{if(recall.current?.recalled!==value) recall.current=null},[value])
  const composition = useRef<ReturnType<typeof observeComposition>>()
  useEffect(() => {
    const guard = observeComposition(document)
    composition.current = guard
    return () => guard.dispose()
  }, [])
  useLayoutEffect(()=>{
    const el=field.current
    if(!el)return
    const last=caret.current
    if(last && el.value){
      el.setSelectionRange(last.start,last.end,last.direction)
      el.scrollTop=last.top
    }
    return ()=>{
      caret.current={start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection,top:el.scrollTop}
    }
  },[field,caret])
  const stopping=busy && !!stop && !value.trim()
  const action=stopping?'stop':busy?'queue':'send'
  const length = value.length + extraLength
  const overflow = length > limit
  const blocked = sending || disabled || !value.trim() || overflow
  function submit(now: boolean) {
    if (blocked) return
    field.current?.focus()
    send(now)
  }
  return (
    <div className="nv-compose-wrap" ref={surface}>
      {busy&&stop&&<div data-working className="nv-working-line">
        <span role="status" aria-label={activity||t.waiting} title={activity||t.waiting}>{activity||glyph('more')}</span>
        {!stopping&&<ActionButton action="stop" hit={24} onClick={stop}/>}
      </div>}
      {above && <div className="nv-compose-above">{above}</div>}
      <div className="nv-compose">
        {mention.menu}
        <textarea
          aria-controls={mention.controls}
          aria-activedescendant={mention.option}
          aria-autocomplete={source?'list':undefined}
          onSelect={e=>mention.update(e.currentTarget)}
          onBlur={mention.close}
          ref={field}
          aria-label={label}
          value={value}
          readOnly={sending}
          placeholder={label}
          rows={2}
          dir="auto"
          aria-invalid={overflow}
          onChange={e=>{
            recall.current=null
            edit(e.currentTarget.value)
            mention.update(e.currentTarget)
          }}
          onKeyDown={(e) => {
            if (composition.current?.guards(e.nativeEvent) || e.nativeEvent.isComposing || e.keyCode===229) return
            if (mention.key(e) || composeKey(e,history??[],recall,edit)) return
            if(e.key==='Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && busy && steer) {
              e.preventDefault()
              if(!e.repeat)submit(true)
              return
            }
            if (
              e.key !== 'Enter' ||
              e.shiftKey ||
              e.altKey ||
              e.ctrlKey ||
              e.metaKey
            )
              return
            e.preventDefault()
            if (!e.repeat) submit(false)
          }}
        />
        {overflow && (
          <small role="alert">
            {t.tooLong} · {length} / {limit}
          </small>
        )}
        <div className="nv-chat-actions">
          {attach}
          {children}
          <span className="nv-submit-slot">
            {busy && steer && value.trim() &&
              <Button variant="plain" title={t.steerHelp} disabled={blocked} onClick={()=>submit(true)}>{t.steer}</Button>}
            <ActionButton action={action} hit={32} tone="solid" className="nv-submit"
              title={stopping?t.stop:busy?t.queueHelp:t.sendHelp} disabled={stopping?false:blocked}
              onClick={()=>stopping?stop?.():submit(false)}/>
          </span>
        </div>
      </div>
      {contextLine && <div className="nv-chat-context">{contextLine}</div>}
    </div>
  )
}
