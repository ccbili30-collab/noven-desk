import { join } from 'node:path'
import { existsSync,copyFileSync,writeFileSync,readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { windowTool } from './window-agent.mjs'
import { runFollow } from './follow-agent.mjs'

export async function runCrew(notify,turnId,config) {
  const {run}=windowTool(config)
  const targets=existsSync(new URL('crew-targets',import.meta.url))
  const read=(threadId,path)=>{
    const cwd=join(process.env.HOME,'潮汐镇')
    const item={id:'read-'+threadId,type:'commandExecution',cwd,command:'cat '+path,
      commandActions:[{type:'read',path}]}
    const ref={threadId,turnId:'turn-'+threadId}
    notify('item/started',{...ref,item:{...item,status:'inProgress'}})
    const aggregatedOutput=readFileSync(join(cwd,path),'utf8')
    return ()=>notify('item/completed',{...ref,item:{...item,status:'completed',exitCode:0,aggregatedOutput}})
  }
  const start=threadId=>{
    notify('item/completed',{turnId,item:{type:'collabAgentToolCall',id:'spawn-'+threadId,
      tool:'spawnAgent',status:'completed',senderThreadId:'local-page-test',
      prompt:threadId,receiverThreadIds:[threadId],agentsStates:{[threadId]:{status:'running'}}}})
    notify('item/completed',{turnId,item:{type:'subAgentActivity',id:'activity-'+threadId,kind:'started',
      agentThreadId:threadId,agentPath:'/root/'+threadId,agentNickname:threadId}})
    notify('turn/started',{threadId,turn:{id:'turn-'+threadId,status:'inProgress'}})
  }
  const stop=threadId=>{
    notify('turn/completed',{threadId,turn:{id:'turn-'+threadId,status:'completed'}})
    notify('item/completed',{turnId,item:{type:'collabAgentToolCall',id:'wait-'+threadId,
      tool:'wait',status:'completed',senderThreadId:'local-page-test',receiverThreadIds:[threadId],
      agentsStates:{[threadId]:{status:'completed',message:'已检查。'}}}})
  }
  const wait=async key=>{
    for(let i=0;i<140 && !existsSync(new URL(key,import.meta.url));i++)await delay(100)
  }
  await run({record:'start'})
  await delay(400)
  start('青岚')
  await delay(680)
  start('云杉')
  await wait('both-helpers')
  const first=targets&&read('青岚','潮汐.md')
  const second=targets&&read('云杉','航线.md')
  if(targets)await wait('targets-reached')
  await delay(900)
  if(first)first()
  stop('青岚')
  await delay(1400)
  if(second)second()
  stop('云杉')
  await delay(900)
  const result=await runFollow(notify,turnId)
  await wait('crew-landed')
  const film=await run({record:'stop'})
  copyFileSync(film.path,new URL('crew.webm',import.meta.url))
  writeFileSync(new URL('crew-ok',import.meta.url),'ok')
  return result
}
