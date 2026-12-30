import type { Work,WorkEvent } from '../../protocol/studio-work.d.ts'

import { iconMarkup } from '../icons/markup.ts'
import type { IconName } from '../icons/outlines.ts'

const strokes = {
  thinking:'tipThinking',
  busy:'tipBusy',
  wait:'tipWait',
  ask:'tipAsk',
  signal:'tipSignal',
  search:'tipSearch',
  read:'tipRead',
  edit:'tipEdit',
  command:'tipCommand',
  capture:'tipCapture',
  record:'tipRecord',
  answer:'tipAnswer',
  stopped:'tipStopped',
  failed:'tipFailed',
  checked:'tipChecked',
} satisfies Record<string,IconName>
export type TipPose = keyof typeof strokes | 'arrow'
const phases: Record<NonNullable<Work['phase']>, TipPose> = {
  thinking:'thinking', reviewing:'search', answering:'answer', delayed:'wait',preparingEdit:'edit',
  connecting:'signal',planning:'edit',command:'command',using:'busy',coordinating:'signal',searching:'search',inspecting:'search',drawing:'edit'
}
const actionPose:Record<WorkEvent['action'],TipPose>={
  read:'read',write:'edit',tool:'busy',looking:'search',placing:'arrow',list:'search',search:'search',
  execute:'command',preview:'search',build:'busy',test:'busy',capture:'capture',copyCapture:'capture',
  startRecording:'record',finishRecording:'record',compare:'read',review:'search',delegate:'signal',
  wait:'wait',question:'ask',stop:'stopped',download:'signal',create:'edit',move:'arrow',rename:'edit',
  delete:'arrow',restore:'arrow',copy:'arrow',branch:'busy',commit:'busy',browse:'signal',web:'search',
  history:'search',picture:'search',illustrate:'edit',verify:'busy',output:'command',undo:'arrow',redo:'arrow',apply:'edit'
}
export function actionTip(action: WorkEvent['action']) {
  return actionPose[action]
}

/** A silent gap has a neutral motion. Only an explicit public phase may show thought. */
export function phaseTip(work:Work):TipPose {
  if(work.waiting)return 'ask'
  if(work.stopping || work.end==='stopped')return 'stopped'
  if(work.end==='failed')return 'failed'
  if(work.end==='unknown')return 'ask'
  if(!work.working)return 'arrow'
  if(work.phase)return phases[work.phase]
  if(work.speech?.writing)return 'answer'
  const running=work.events?.find(event=>event.outcome==='running' && event.id===work.step?.id)
  return running?actionTip(running.action):'busy'
}

/** The containing cursor owns the screen coordinate and retains its original arrow underneath. */
export function poseTip(node:HTMLElement, pose:TipPose) {
  if(node.dataset.pose===pose)return
  node.dataset.pose=pose
  node.querySelector('.nv-tip-tool')?.remove()
  if(pose==='arrow'||!Object.hasOwn(strokes,pose))return
  const glyph=node.ownerDocument.createElement('template')
  glyph.innerHTML=iconMarkup(strokes[pose])
  const svg=glyph.content.firstElementChild
  if(svg) {
    svg.classList.add('nv-tip-tool')
    node.append(svg)
  }
}
