import type { PointerEvent as ReactPointer } from 'react'
import { startLift } from '../../controls/pointer-drag.ts'
import { spatialPhysics, type SpatialEntityPayload } from './spatial-physics.ts'

/** Trees and parked stickers share the desk's lift, release and cancellation. */
export function beginLift(e: ReactPointer, source: { parked: string } | { tree: SpatialEntityPayload }) {
  const { clientX: x, clientY: y } = e
  const rect = e.currentTarget.getBoundingClientRect()
  const parked = 'parked' in source
  let id: string | undefined
  startLift(e, {
    grab() {
      if (parked) {
        if (!spatialPhysics.grabParked(source.parked, x, y)) return false
        id = source.parked
      } else {
        id = spatialPhysics.lift({entity:source.tree, pointerX:x, pointerY:y, rectLeft:rect.left, rectTop:rect.top,
          width:rect.width, height:rect.height})
      }
      return !!id
    },
    move(x, y) { if (id) spatialPhysics.move(id, x, y, parked) },
    release(x, y) { if (id) spatialPhysics.release(id, x, y, parked) },
    cancel() { if (id) spatialPhysics.cancel(id) },
  })
}
