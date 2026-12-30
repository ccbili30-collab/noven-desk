import { useCallback, useMemo, useState } from 'react'
import { saved, stash } from './memory.ts'

export type Placement = 'split' | 'focus' | 'float'

export function needsFullWidth(surface:Element|null) {
  return !!surface && getComputedStyle(surface).getPropertyValue('--chat-overlay').trim()==='1'
}

function preference(key:string): Placement {
  const mode=saved(key)
  if (mode==='split' || mode==='focus' || mode==='float') return mode
  return saved('noven.chat.focus')==='1' ? 'focus':'split'
}

/** The window owns the desk, including when a different page temporarily
 * unmounts the conversation. Never change a recipient when arranging a view. */
export function usePlacement(scope:string | undefined) {
  const key = scope + '.placement'
  const [selected,set] = useState<{key:string; mode:Placement}>()
  const [folded,fold] = useState(false)
  const fallback = useMemo(()=>preference(key),[key])
  const placement = selected?.key===key ? selected.mode : fallback
  const place = useCallback((mode:Placement) => {
    fold(false)
    set({key,mode})
    stash(key,mode)
  },[key])
  const revealDocument = useCallback(() => {
    const room = document.querySelector<HTMLElement>('.nv-workspace > .nv-room')
    if (placement==='focus') place('split')
    if (placement==='float' || needsFullWidth(room)) fold(true)
  },[placement,place])
  return { placement, place, folded, fold, revealDocument, cardKey:key+'.card' }
}
export type ChatSurface = ReturnType<typeof usePlacement>
