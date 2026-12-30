import { pointOfContact } from '../../controls/motion/work-motion.ts'
import { duration } from '../../controls/motion/timing.ts'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import type { nativeRoom } from './native-room.ts'
import type { Target } from './work-targets.ts'

/** Report only the geometry of witnessed originals. A path alone never moves a pointer to a sticker. */
export function shareWorkSpots(
  room:ReturnType<typeof nativeRoom>,
  activity:StudioActivity,
  targets:ReadonlyMap<string,Target>
) {
  const { work }=activity
  const tasks=[work.step,...(work.parallel??[]),...(work.agents??[]).map(agent=>agent.read)].filter(step=>step && !step.failed && step.paths.length)
  if(tasks.length<2 && !tasks.some(step=>step?.agent))return
  let last=''
  const sample=()=>{
    if(document.hidden)return
    const points=tasks.flatMap(step=>{
      if(!step || step.failed)return []
      const path=step.paths[0]
      const target=path && targets.get(path)
      if(!target || (!target.active && target.light!=='seen') || target.path!==path || !step.originals?.some(ref=>ref.path===path && ref.file?.fileId===target.fileId))return []
      const spot=room.presence.contact(target)
      if(!spot)return []
      // Only re-use text already painted on the witnessed card. Never open the file to fill a waiting pane.
      const node=spot.node
      const body=step.action==='read' && node?.matches('article.sticker') && node.dataset.sourceId===target.fileId
        ? node.querySelector('.st-body .rt-prose') : undefined
      const text=body && (body.children.length
        ? Array.from(body.children,line=>line.textContent).join('\n')
        : body.textContent)?.trim()
      return [{id:step.id,...spot.at,...(text && {preview:text.slice(0,240)})}]
    })
    const spots={main:pointOfContact(),points}
    const key=JSON.stringify(spots)
    if(key!==last)room.shareSpots(activity,spots)
    last=key
  }
  // Scroll and in-progress folder transitions can move the target without a new tool event.
  let frame=0
  let measured=-Infinity
  const update=(time:number)=>{
    if(time-measured>=duration.swap){
      sample()
      measured=time
    }
    frame=requestAnimationFrame(update)
  }
  const resume=()=>{
    cancelAnimationFrame(frame)
    if(!document.hidden){
      measured=-Infinity
      update(performance.now())
    }
  }
  document.addEventListener('visibilitychange',resume)
  resume()
  return ()=>{
    cancelAnimationFrame(frame)
    document.removeEventListener('visibilitychange',resume)
  }
}
