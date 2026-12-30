/** One owner for actionable icon geometry, semantics and menu rows. */
import { forwardRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react'
import { duration } from '../../controls/motion/timing.ts'
import { Button, glyph, Tooltip, type MenuItem } from './primitives.tsx'
import { command, type ActionName } from './action-locales.ts'

export type Hit = 24 | 28 | 32 | 36
export type ActionProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  action: ActionName
  hit?: Hit
  label?: string
  caption?: ReactNode
  trailing?: boolean
  tone?: 'normal' | 'solid' | 'quiet'
}

export const ActionButton = forwardRef<HTMLButtonElement,ActionProps>(function ActionButton({
  action,hit=28,label,caption,trailing=false,tone='normal',className='',children,title,...props
},ref){
  const item=command(action)
  const text=label??item.label
  const symbol=glyph(item.icon)
  const button=<Button variant="plain" ref={ref} className={`nv-action ${className}`}
    data-action={action} data-hit={hit} data-tone={tone} data-danger={item.danger||undefined}
    data-caption={caption!=null||undefined} aria-label={text} title={caption!=null?title:undefined} {...props}>
    {!trailing && symbol}
    {caption!=null && <span className="nv-caption">{caption}</span>}
    {trailing && symbol}
    {children}
  </Button>
  return caption!=null?button:<Tooltip portal side="top" label={title||text} delayMs={duration.hint}
    disabled={!!props.disabled||!!props['aria-haspopup']&&props['aria-expanded']===true}>{button}</Tooltip>
})

/** Keep contextual command implementations scoped to the live selection. */
export function actionItem(action:ActionName, fields:Partial<Pick<MenuItem,'id'|'label'|'disabled'|'shortcut'>>={}):MenuItem {
  const {icon,...item}=command(action)
  return {...item,icon:glyph(icon),...fields}
}

type Slot=ReactElement|null|false
/** Secondary operations live in a menu. Type markers on names are not another operation. */
export function ActionBar({children,className=''}:{children:Slot|[Slot,Slot,Slot?];className?:string}){
  return <div role="group" className={`nv-action-bar ${className}`}>{children}</div>
}
