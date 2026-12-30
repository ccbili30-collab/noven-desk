import { motionPreference } from '../../controls/motion/timing.ts'

/** Drive the door and the lamp from one scalar each. Reversals keep hinge velocity. */
export function bindRoomEntrances(root: HTMLElement) {
  const door = root.querySelector<HTMLElement>('.sq-create')!
  const lamp = root.querySelector<HTMLElement>('.sq-agent')!
  const beam = door.querySelector('path[data-beam]')!
  const wire = lamp.querySelector('[data-wire]')!
  const tip = lamp.querySelector('[data-tip]')!
  const reduced = motionPreference()
  const events = new AbortController()
  let angle = 12, speed = 0, hinge = 0, cord = 0, pull = 0

  function swing(value: number) {
    angle = value
    const radians = angle * Math.PI / 180
    const x = 74 * Math.cos(radians) / (1 + 74 * Math.sin(radians) / 310)
    door.style.setProperty('--angle', angle + 'deg')
    door.style.setProperty('--edge', String(.56 * Math.sin(radians)))
    door.style.setProperty('--shade', String(x / 74))
    beam.setAttribute('d', 'M' + x + ' 0H74L94 21H' + (x * 1.46 - 14) + 'Z')
  }
  function moveDoor(open: boolean) {
    cancelAnimationFrame(hinge)
    const end = open ? 74 : 12, rate = open ? 12.7 : 14.4
    let last = performance.now()
    function step(now: number) {
      const dt = Math.min(.05, Math.max(0, now - last) / 1000)
      last = now
      const distance = angle - end, c = speed + rate * distance, decay = Math.exp(-rate * dt)
      speed = (speed - rate * c * dt) * decay
      if (reduced.matches || (Math.abs(distance) < .035 && Math.abs(speed) < .5)) {
        speed = 0
        swing(end)
        return
      }
      swing(end + (distance + c * dt) * decay)
      hinge = requestAnimationFrame(step)
    }
    step(last)
  }
  function moveLamp(on: boolean) {
    cancelAnimationFrame(pull)
    const from = cord, to = on ? 8 : 0, start = performance.now()
    function step(now: number) {
      const u = reduced.matches ? 1 : Math.min(1, Math.max(0, now - start) / (on ? 230 : 180))
      cord = from + (to - from) * u * u * (3 - 2 * u)
      wire.setAttribute('y2', String(65 + cord))
      tip.setAttribute('cy', String(65 + cord))
      const power = Math.min(1, Math.max(0, (cord - 2) / 6))
      lamp.style.setProperty('--power', String(power))
      lamp.style.setProperty('--lit', power * 100 + '%')
      if (u < 1) pull = requestAnimationFrame(step)
    }
    step(start)
  }
  function bind(el: HTMLElement, move: (active: boolean) => void) {
    let active = false
    function update() {
      const next = el.matches(':hover,:focus-visible')
      if (active !== next) move(active = next)
    }
    for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
      el.addEventListener(event, update, { signal: events.signal })
    }
    update()
  }
  swing(angle)
  bind(door, moveDoor)
  bind(lamp, moveLamp)
  return () => {
    events.abort()
    cancelAnimationFrame(hinge)
    cancelAnimationFrame(pull)
  }
}
