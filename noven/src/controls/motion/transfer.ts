import { travellingLamp } from '../icons/markup.ts'
import { duration, easing, motionPreference } from './timing.ts'

export type Box = Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>

/** Viewport coordinates of an item inside a same-origin desk frame. */
export function frameBox(frame: Element, element: HTMLElement): Box {
  const host = frame.getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  return { left: host.left + rect.left, top: host.top + rect.top, width: rect.width, height: rect.height }
}

/** Derive a transform around the centre, without changing the target's layout or hit geometry. */
export function fitBox(from: Box, to: Box, scale = true) {
  const x = from.left - to.left + (from.width - to.width) / 2
  const y = from.top - to.top + (from.height - to.height) / 2
  return `translate(${x}px, ${y}px)` + (scale ? ` scale(${from.width / Math.max(1, to.width)},${from.height / Math.max(1, to.height)})` : '')
}

/** Interpolate bounds independently of the contents. Keep round corners circular under unequal scales. */
export function blendBox(a: Box, b: Box, t: number): Box {
  const mix = (x: number, y: number) => x + t * (y - x)
  return {left:mix(a.left,b.left),top:mix(a.top,b.top),width:mix(a.width,b.width),height:mix(a.height,b.height)}
}

/** A transient surface can carry artwork, never controls or focusable content. */
export function layer(className: string, box: Box) {
  const skin = document.createElement('span')
  skin.inert = true
  skin.dataset.motionSurface = ''
  skin.setAttribute('aria-hidden', 'true')
  skin.className = className
  Object.assign(skin.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '930',
    left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px',
  })
  document.body.append(skin)
  return skin
}

/** Every transition owns exactly its surfaces and animations, including mid-flight cancellation. */
export function transfer() {
  const media = motionPreference()
  const animations = new Set<Animation>()
  const cleanups = new Set<() => void>()
  let timer = 0, frame = 0
  function stop() {
    window.clearTimeout(timer)
    cancelAnimationFrame(frame)
    animations.forEach(action => action.cancel())
    animations.clear()
    cleanups.forEach(clean => clean())
    cleanups.clear()
    media.removeEventListener('change', stop)
    window.removeEventListener('resize', stop)
    document.removeEventListener('visibilitychange', stop)
  }
  media.addEventListener('change', stop)
  window.addEventListener('resize', stop)
  document.addEventListener('visibilitychange', stop)
  return {
    stop,
    cleanup(fn: () => void) { cleanups.add(fn) },
    draw(node: Element | null | undefined, keys: Keyframe[], ms: number = duration.expand, ease: string = easing.in) {
      if (!node || !node.isConnected) return
      const fade = node.hasAttribute('data-motion-surface') && keys.at(-1)?.opacity === 0
      const animation = node.animate(keys, { duration: ms, easing: ease, fill: fade ? 'both' : 'backwards' })
      animations.add(animation)
      return animation
    },
    /** Only during the reveal, e.g. while a project frame or the conversation mounts. */
    untilReady(visit: (ms: number) => boolean) {
      const start = performance.now()
      const tick = (now: number) => {
        if (!visit(now - start)) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    },
    /** Background windows may suspend their frame clock. */
    endAfter(ms: number) { window.clearTimeout(timer); timer = window.setTimeout(stop, ms + duration.lead) },
  }
}

/** Carry the same drawing across the frame boundary without sharing DOM, drafts or focus. */
export function liftLamp(from: Box, track: ReturnType<typeof transfer>, accent?: string) {
  const card = layer('nv-lamp-seat', from)
  const art = layer('nv-lamp-art', from)
  Object.assign(card.style, {
    border:'1px solid var(--nv-divider, var(--border))', borderRadius:'19px',
    background:'var(--nv-surface, var(--background))', boxSizing:'border-box',
    boxShadow:'var(--nv-shadow-sticker,0 2px 10px color-mix(in srgb,var(--foreground) 5%,transparent))',
  })
  art.style.cssText += ';box-sizing:border-box;padding:15px 16px 46px;--power:.8;'
  art.innerHTML = travellingLamp
  const drawing = art.querySelector('svg')!
  Object.assign(drawing.style, {position:'static',width:'100%',height:'100%'})
  if (!getComputedStyle(art).getPropertyValue('--nv-accent')) {
    for (const [token, key] of Object.entries({
      accent:'primary', 'primary-text':'foreground', pane:'muted', surface:'background', 'secondary-text':'muted-foreground',
    })) art.style.setProperty('--nv-' + token, 'var(--' + key + ')')
  }
  if (accent) art.style.setProperty('--nv-accent', accent)
  track.cleanup(() => { card.remove(); art.remove() })
  const ms = duration.expand + duration.glide
  let reveal: Animation | undefined
  return (editor: HTMLElement) => {
    const target = editor.getBoundingClientRect()
    const point = {left:target.left,top:target.top,width:Math.min(116,target.width),height:target.height}
    const moving = !!reveal
    if (reveal?.effect instanceof KeyframeEffect) {
      reveal.effect.target = editor
    } else {
      track.draw(card,[{opacity:1},{opacity:1,offset:.78},{opacity:0}],ms,'linear')
      track.draw(art,[{opacity:1},{opacity:1,offset:.41},{opacity:0,offset:.78},{opacity:0}],ms,'linear')
      reveal = track.draw(editor,[{opacity:0},{opacity:0,offset:.7},{opacity:1,offset:.92},{opacity:1}],ms,'linear')
    }
    // A composer can replace its first draft field mid-flight. Turn from the current pose without replaying.
    const left = Math.max(1, ms * .78 - Number(reveal?.currentTime ?? 0))
    function carry(node: HTMLElement, transform: string) {
      const before = {transform:getComputedStyle(node).transform}
      const move = track.draw(node,[before,{transform}],left,moving ? easing.out : easing.in)
      move?.effect?.updateTiming({fill:'both'})
    }
    carry(card,fitBox(target,from))
    carry(art,fitBox(point,from,false)+' scale(.48)')
    const events = ['pointerdown','beforeinput'] as const
    for (const event of events) editor.addEventListener(event, track.stop, true)
    track.cleanup(() => {
      for (const event of events) editor.removeEventListener(event, track.stop, true)
    })
  }
}
