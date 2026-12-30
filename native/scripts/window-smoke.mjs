import assert from 'node:assert/strict'
import { copyFileSync,existsSync,readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'

export async function checkWindowTool({home,page,editor,instance}){
  const copied=await instance.evaluate(({clipboard})=>{
    const sink=async items=>{
      if(globalThis.testClipboardPng) throw new Error('clipboard in use')
      const image=await items[0].getType('image/png')
      globalThis.testClipboardPng=Buffer.from(await image.arrayBuffer()).toString('base64')
    }
    Object.defineProperty(clipboard,'write',{value:sink})
    return clipboard.write===sink
  })
  assert(copied,'禁止操作系统剪贴板')
  copyFileSync(new URL('./fixtures/window-agent.mjs',import.meta.url),join(home,'window-agent.mjs'))
  writeFileSync(join(home,'window-check'),'go')
  await editor.click()
  await page.keyboard.insertText('核对当前窗口的局部和全图。')
  await page.locator('[data-studio-key]:visible').last().click()
  const result=join(home,'window-ok')
  const failed=join(home,'check-failure')
  const dot=page.locator('[data-studio-status] [data-studio-recording]:visible')
  assert.equal(await dot.isVisible(),false)
  let seen=false,moved=false
  for(let i=0;i<240&&!existsSync(result);i++){
    if(!seen && await dot.isVisible()){
      seen=true
      await page.screenshot({path:join(home,'recording.png')})
    }
    if(!moved&&existsSync(join(home,'window-move'))){
      await dot.waitFor({timeout:2500})
      await page.locator('[data-studio-bar]').getByRole('button',{name:'切换对话',exact:true}).click({timeout:2500})
      await page.getByRole('menuitem',{name:'新对话',exact:true}).first().click({timeout:2500})
      await page.locator('[data-noven-layout]:not([data-studio-window])').waitFor({timeout:3500})
      await dot.waitFor({state:'hidden',timeout:2500})
      moved=true
      writeFileSync(join(home,'window-moved'),'yes')
    }
    if(existsSync(failed))throw Error(readFileSync(failed,'utf8'))
    await delay(100)
  }
  assert(existsSync(result),'窗口测试未完成')
  assert(seen,'录制过程没有标记')
  assert(moved,'未核对录制时切换对话')
  console.log('中途切换会话，录制标记消失，原助手不能再取图，也不能取回中断的录像')
  await dot.waitFor({state:'hidden'})
  const buffer=await instance.evaluate(()=>globalThis.testClipboardPng)
  assert(buffer && Buffer.from(buffer,'base64').equals(readFileSync(join(home,'copy.png'))),'复制的整窗与返回图应逐字节相同')
  const meta=JSON.parse(readFileSync(result,'utf8'))
  assert.deepEqual(meta.window,await page.evaluate(()=>({width:innerWidth,height:innerHeight})))
  const pixel=await instance.evaluate(({nativeImage},file)=>Array.from(nativeImage.createFromPath(file).crop({x:11,y:12,width:1,height:1}).toBitmap().slice(0,3)).reverse(),join(home,'spot.png'))
  assert.deepEqual(pixel,meta.spot.rgb)
  for(const [name,size] of [['video.webm',meta.window],['region.webm',{width:320,height:180}]]){
    const output=execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_name,width,height,nb_read_frames','-of','json',join(home,name)],{encoding:'utf8'})
    const [stream]=JSON.parse(output).streams
    assert.equal(stream.codec_name,'vp8')
    assert.equal(stream.width,size.width)
    assert.equal(stream.height,size.height)
    assert(Number(stream.nb_read_frames)>2)
    console.log(name,stream)
  }
  const dir=process.env.NOVEN_CAPTURE_DIR
  if(dir)for(const name of ['full.png','part.png','spot.png','recording.png','video.webm','region.webm'])copyFileSync(join(home,name),join(dir,name))
  console.log('窗口与复制逐字节相同，坐标和区域均已核对，越界被拒绝，未接触真实剪贴板',meta)
}
