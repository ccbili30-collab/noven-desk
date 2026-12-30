import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { textDigest } from '../src/protocol/text-digest.ts'
import { rename, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function checkIntent({page,c,root,view,post,hand,look,call,arrange,errors}) {
  const pick=async (id,message)=>{
    const card=c.locator('article[data-id="'+id+'"]')
    await card.click()
    await c.locator('article.is-selected[data-id="'+id+'"]').waitFor()
    await post({kind:'submitted',message:'draft-'+message})
    await page.waitForTimeout(55)
  }
  await view(null,true)
  const s = page.frameLocator('iframe')
  await c.locator('article[data-id="dir-甲"]').click()
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  await post({kind:'activity',work:{turn:'opened',working:false,waiting:false,end:null,canStop:false,
    edits:[],step:null,reply:''}})
  await post({kind:'locate',turn:'opened',token:randomUUID(),at:Date.now(),still:true,
    path:'灯塔.md',read:{start:1,end:1,digest:await textDigest('灯火')}})
  await s.locator('[data-walk-file="灯塔.md"][data-phase="read"]').waitFor()
  assert.equal(await s.locator('section.nv-room').first().evaluate(node=>node.inert),true)
  await post({kind:'submitted',message:'draft-here'})
  const following = hand('enter')
  await view('here',true)
  await following
  const here = await look()
  assert.equal(here.atSend.kind,'doc')
  assert.equal(here.atSend.path,'灯塔.md')
  assert.equal(here.selected,'file-灯塔.md')
  assert.equal(await s.locator('section.nv-room').first().evaluate(node=>node.inert),false)
  const leaving = hand('leave')
  await view(null,true)
  await leaving
  console.log('跟随看灯塔时追问这里，只引用眼前的文稿，下面选中的甲目录不参与')
  await pick('file-灯塔.md','a')
  await pick('dir-甲','removed')
  await pick('dir-乙','b')
  await c.locator('article[data-id="dir-甲"]').click()
  for (const [id,path] of [['b','dir-乙'],['a','file-灯塔.md']]) {
    const entered=hand('enter')
    await view(id,true)
    await entered
    assert.equal((await look()).selected,path)
    if (id==='b') {
      const title=c.locator(':is(.capsule.active, #hall-id h1, #folder-path)[data-work-spot="eye"]')
      const boxTitle=await title.boundingBox()
      assert.ok(boxTitle)
      assert.equal(await c.locator('article[data-work-spot="eye"]').count(),0)
      const pointer=page.frameLocator('iframe').locator('.nv-work-presence > .nv-assistant-cursor')
      await pointer.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)).then(()=>true))
      const tip=await pointer.boundingBox()
      assert.ok(tip && tip.x+tip.width>boxTitle.x && tip.x<boxTitle.x+boxTitle.width &&
        tip.y+tip.height>boxTitle.y && tip.y<boxTitle.y+boxTitle.height,JSON.stringify({boxTitle,tip}))
      if(process.env.STUDIO_MOTION_SAMPLE)
        await page.screenshot({path:join(process.env.STUDIO_MOTION_SAMPLE,'read-page.png')})
      await post({kind:'view',canvasExposed:true,boardTurn:id,message:'draft-'+id,visible:false,compact:false,edge:true})
      const report=working=>post({kind:'activity',work:{turn:id,working,waiting:false,canStop:working,
        end:null,step:null,reply:working?'':'这句指向乙。',edits:[]}})
      await report(true)
      await report(false)
      const note=page.frameLocator('iframe').locator('.nv-work-whisper')
      await note.waitFor()
      const box=await note.boundingBox()
      const target=await c.locator('article[data-id="dir-乙"]').boundingBox()
      assert.ok(box && target)
      assert.ok(box.x+box.width>target.x && box.x<target.x+target.width &&
        Math.abs(box.y-(target.y+target.height))<20,JSON.stringify({box,target}))
      assert.equal(await c.locator('article.is-selected').getAttribute('data-id'),'dir-甲')
      if(process.env.STUDIO_MOTION_SAMPLE)
        await page.screenshot({path:join(process.env.STUDIO_MOTION_SAMPLE,'reply-b.png')})
      console.log('整页指针落在标题，回复在原发言选中的乙旁边，当前手选甲保持不动')
      await post({kind:'activity',work:null})
    }
    const left=hand('leave')
    await view(null,true)
    await left
  }
  await post({kind:'withdrawn',message:'draft-removed'})
  await view('removed',true)
  await assert.rejects(look())
  await view('unknown',true)
  await assert.rejects(look())
  await view('a',true)
  await assert.rejects(look())
  await view(null,true)
  await pick('file-灯塔.md','now')
  await pick('dir-甲','paused')
  await pick('dir-乙','later')
  const entered=hand('enter')
  await view('now',true)
  await entered
  assert.equal((await look()).selected,'file-灯塔.md')
  const left=hand('leave')
  await post({kind:'view',canvasExposed:true,stopped:'now',visible:true})
  await left
  await view('now',true)
  await assert.rejects(look())
  await view(null,true)
  const resume=async(id,expected)=>{
    const opened=hand('enter')
    await view(id,true)
    await opened
    assert.equal((await look()).selected,expected)
  }
  await resume('paused','dir-甲')
  const other=randomUUID()
  await post({kind:'view',session:other,canvasExposed:true,visible:true})
  assert.equal((await look()).selected,'dir-甲','只切换会话，第一场仍可读到原位置')
  await c.locator('article[data-id="file-灯塔.md"]').click()
  await post({kind:'submitted',session:other,message:'draft-later'})
  await view(null,true)
  await resume('later','dir-乙')
  const closed=hand('leave')
  await view(null,true)
  await closed
  await view('later',true)
  await assert.rejects(look())
  console.log('停止首条后恢复，切换到同编号消息的另一条对话再回来，位置仍归各自消息')
  await view(null,true)
  // A neighbouring file was replaced while two distinct messages waited.
  const replaced='file-灯塔.md', safe='dir-乙'
  await c.locator('article[data-id="dir-甲"]').click()
  await pick(replaced,'stale')
  await pick(safe,'safe')
  const old=join(root,'灯塔.md')
  const original=join(root,'原来的灯塔.md')
  await rename(old,original)
  await writeFile(old,'替代品')
  await c.locator('article[data-id="file-原来的灯塔.md"]').waitFor()
  const denied=hand('enter')
  await view('stale',true)
  await denied
  const ended=hand('leave')
  await assert.rejects(look())
  await ended
  await view(null,true)
  const start=hand('enter')
  await view('safe',true)
  await start
  const limited=await look()
  assert.equal(limited.selected,safe)
  assert.equal(limited.scope,'selection')
  assert.deepEqual(limited.canvas_layout.map(tile=>tile.id),[safe])
  assert.deepEqual(limited.atSend.viewport.visible.map(tile=>tile.id),[safe])
  assert.ok(!JSON.stringify(limited).includes('灯塔'))
  assert.ok(!('totalHidden' in limited) && !('entries' in limited) && !('hidden' in limited))
  await assert.rejects(call('noven_canvas_get_state',{hidden:true}))
  await assert.rejects(call('noven_canvas_get_state',{theme:true}))
  await assert.rejects(look('甲'))
  const label=id=>({kind:'label',id,title:'另一处海风'})
  await assert.rejects(arrange((await look()).revision,[label(replaced)]))
  await assert.rejects(arrange((await look()).revision,[{kind:'compose'}]))
  const result=await arrange((await look()).revision,[label(safe)])
  assert.equal(result.status,'saved')
  assert.deepEqual(result.items.map(t=>t.id),[safe])
  assert.equal((await look()).canvas_layout[0].title,'另一处海风')
  assert.equal(await readFile(old,'utf8'),'替代品')
  assert.equal(await readFile(original,'utf8'),'灯火')
  console.log('相邻原件被同名替换，保留独立发言的选中对象，拒绝查看替换件、跨页与整桌操作')
  assert.deepEqual(errors,[])
  console.log('调序且撤掉中间一封，按实际开场消息核对，未知与重复记录均不取得工作台')
}
