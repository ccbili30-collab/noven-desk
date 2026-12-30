import {useLayoutEffect, useRef, type RefObject} from 'react'
import {transfer} from '../../controls/motion/transfer.ts'
import {duration, easing, motionPreference} from '../../controls/motion/timing.ts'
import type {WorldEntry} from '../pages/WorldEntry.tsx'

/** The headings stay on the shelf. Only the chosen section opens and gives the rows below it space. */
export function useShelfTransfer(root: RefObject<HTMLElement>, step: WorldEntry['step']) {
  const start = useRef<{direct:boolean; left:boolean}>()
  const previous = useRef<{bot:number; project:number}>()
  useLayoutEffect(() => {
    const hand = start.current
    start.current = undefined
    const place = root.current
    if (!place) return
    const bot = place.querySelector<HTMLElement>('[data-slot=assistants]')
    const project = place.querySelector<HTMLElement>('[data-slot=project]')
    const before = previous.current
    const now = {bot:bot?.offsetHeight ?? 0,project:project?.offsetHeight ?? 0}
    previous.current = now
    const slot = step === 'assistants' ? bot : project
    if (hand) slot?.scrollIntoView({block:'nearest',behavior:'instant'})
    if (!before || motionPreference().matches || document.querySelector('.nv-project-badge')) return
    const track = transfer()
    const shift = before.bot - now.bot
    const below = shift + before.project - now.project
    function slide(node:Element|null, y:number) {
      if (y) track.draw(node,[{transform:'translateY('+y+'px)'},{transform:'none'}],duration.settle,easing.out)
    }
    if (shift) {
      for(const item of place.querySelectorAll('.nv-work-threads>.nv-shelf-place,[data-slot=project]')) slide(item,shift)
    }
    slide(place.querySelector('.nv-project-stack'), below)
    const row = slot?.querySelector<HTMLElement>('.nv-entry-halves,.nv-split,.nv-name-line')
    if (hand && row && slot) {
      const plus = slot.querySelector('.nv-shelf-head [data-action^=add]')
      const from = hand.direct ? 'inset(0 0 78% 96% round 12px)'
        : hand.left ? 'inset(0 54% 96% 0 round 12px)' : 'inset(0 0 96% 54% round 12px)'
      track.draw(plus,[
        {transform:'scale(1)'},{transform:'scale(.82)',offset:.24},
        {transform:'scale(1.08)',offset:.68},{transform:'none'},
      ],duration.settle)
      track.draw(row,[
        {clipPath:from, transform:'translateY(-4px)',easing:hand.direct?easing.out:easing.in},
        {clipPath:'inset(0 0 0 0 round 12px)',transform:'translateY(1px)',offset:.74,easing:easing.out},
        {clipPath:'inset(-4px round 12px)',transform:'none'},
      ],duration.reveal,'linear')
    }
    track.endAfter(duration.reveal)
    return track.stop
  }, [root,step])
  return (button:HTMLElement) => {
    start.current = {direct:!!button.closest('.nv-shelf-group'),left:!button.previousElementSibling}
  }
}
