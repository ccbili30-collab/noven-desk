import { duration, motionPreference } from '../../controls/motion/timing.ts'
import { forgetContact, pointOfContact, seedContact, retainContact } from '../../controls/motion/work-motion.ts'
import { flightPoint, isSeat, progress, readyPoint, stamp, type Flight, type Passage, type SendSeat } from '../../controls/motion/send-flight.ts'

/** Both visible planes use the same clock. A read can interrupt departure without waiting for a frame. */
export function sendJourney(post: (part: Passage) => void) {
  let home: SendSeat | undefined
  let crossing: Flight | undefined
  let returning: number | undefined
  let away = false
  let leaving:number|undefined
  let waiting: string | undefined
  let deadline: number | undefined
  function claim() {
    waiting = undefined
    window.clearTimeout(deadline)
  }
  const clear = () => {
    window.clearTimeout(leaving)
    if (crossing) post({ way: 'clear' })
    crossing = undefined
  }
  function cancel() {
    retainContact()
    claim()
    window.clearTimeout(returning)
    returning = undefined
    away = false
    clear()
  }
  function hold() {
    if (!crossing && !returning) retainContact(pointOfContact() ?? (home && readyPoint(home)))
  }
  function join() {
    if (crossing) seedContact(flightPoint(crossing, progress(crossing)))
    clear()
    if (away) hold()
  }
  function start(origin: SendSeat, admission?: string) {
    if (away || document.hidden) return
    cancel()
    away = true
    if (admission) {
      waiting = admission
      // If a launch never yields a turn, retire the visual only. No inference about delivery.
      deadline = window.setTimeout(cancel, 30000)
    }
    const tip = readyPoint(home ?? origin)
    if(motionPreference().matches) {
      seedContact(tip)
      hold()
      return
    }
    crossing = { way: 'out', home: origin, tip, at: stamp() }
    post(crossing)
    leaving=window.setTimeout(join,duration.glide)
  }
  function finish(detach: () => void) {
    if (!away || returning !== undefined) return
    // A short answer can land in the very frame that opened the turn. Keep its paper readable.
    returning = window.setTimeout(() => {
      returning = undefined
      if (!away) return
      away = false
      retainContact()
      detach()
      const tip = crossing ? flightPoint(crossing, progress(crossing)) : pointOfContact()
      forgetContact()
      if (!home || !tip || document.hidden || motionPreference().matches) return clear()
      crossing = { way: 'in', home, tip, at: stamp() }
      post(crossing)
    }, duration.place)
  }
  return { start, join, finish, cancel, claim, hold,
    pending: () => waiting,
    landing: () => returning !== undefined,
    dock(value: unknown, anchored = false) {
    const previous=home
    home = isSeat(value) ? value : undefined
    if (!home || !away || returning || anchored) return
    const next = readyPoint(home)
    if (crossing?.way === 'out') {
      // Folding the composer moves the landing point, never the original send key or clock.
      crossing.tip = next
      return
    }
    if (!previous) return
    const contact = pointOfContact()
    const old = readyPoint(previous)
    if (old.x === next.x && old.y === next.y) return
    if (!contact || Math.hypot(old.x-contact.x,old.y-contact.y)<2) {
      seedContact(next)
      hold()
    }
  } }
}
