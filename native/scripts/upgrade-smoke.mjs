// Use one disposable profile across a real prior desktop binary and the new source build.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

export async function exerciseUpgrade(instance,page,studio,{home,support,stage,priorBundle,profile}){
  page.setDefaultTimeout(14000)
  const cmd=join(home,'bin/codex')
  const opened=studio.locator('section[data-project][data-here=true]').filter({hasText:'纸桥'}).first()
  const editor=page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  const original='黑板上还留着上一次写的字。'
  const draft='明天的草稿，还没有发。'
  const reply='七月的收件人在灯塔以东。'
  const file=join(support,'studio/projects/纸桥/旧页.md')
  const save=async label=>{
    if (process.env.NOVEN_CAPTURE_DIR) await page.screenshot({path:join(process.env.NOVEN_CAPTURE_DIR,label+'.png'),scale:'css'})
  }
  if(stage==='fresh'){
    const version=await instance.evaluate(({app})=>app.getVersion())
    assert.equal(version,'1.4.311-noven.22')
    await page.evaluate(cmd=>window.api.settings.set({agentCmdOverrides:{codex:cmd},telemetryEnabled:false}),cmd)
    await page.reload()
    await studio.locator('.sq-create:visible').first().click()
    await studio.locator('[data-make=create]').first().click()
    const name=studio.locator('.nv-found-name input[name=title]').first()
    await name.fill('纸桥')
    await name.press('Enter')
    await opened.waitFor()
    await editor.click()
    await page.keyboard.insertText('第一封信。')
    await page.locator('[data-studio-key]:visible').last().click()
    await page.getByText(reply,{exact:true}).first().waitFor()
    await editor.click()
    await page.keyboard.insertText(draft)
    writeFileSync(file,original)
    await delay(1400)
    await save('换版前-旧版草稿')
    console.log('第 22 版已写入临时项目、对话、未发文字和原件。')
    return
  }
  await opened.waitFor()
  assert.equal(readFileSync(file,'utf8'),original)
  assert.equal((await page.evaluate(()=>window.api.settings.get())).agentCmdOverrides.codex,cmd)
  await page.getByText(reply,{exact:true}).first().waitFor()
  await editor.waitFor()
  assert.equal((await editor.innerText()).trim(),draft)
  await save('换版后-原对话')
  console.log('新版保留原项目、消息、原件、未发文字、助手设置。')
  if(process.argv.includes('--inspect-upgrade')) {
    await studio.locator('.nv-side-foot [data-action=settings]').click()
    const sidebar=page.locator('[data-settings-sidebar]')
    await sidebar.getByRole('button',{name:'版本与更新'}).click()
    const update = page.locator('[data-studio-update]')
    await update.getByText(profile.version,{exact:false}).waitFor()
    await instance.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})},priorBundle)
    await update.getByRole('button',{name:'选择安装包'}).click()
    await update.getByText(/临时签名/).waitFor()
    assert.equal(await update.getByRole('button',{name:'重启并更新'}).count(),0)
    await save('核对旧安装签名')
    console.log('日常版与源码版资料独立。临时签名无法进入安装。')
  }
}

export async function exerciseCloseDuringMove(instance,page,studio,support){
  const {mkdirSync,existsSync}=await import('node:fs')
  await studio.locator('.sq-create:visible').first().click()
  await studio.locator('[data-make=create]').first().click()
  const name=studio.locator('.nv-found-name input[name=title]').first()
  await name.fill('灯塔')
  await name.press('Enter')
  await studio.locator('section[data-project][data-here=true]').filter({hasText:'灯塔'}).first().waitFor()
  const project=join(support,'studio/projects/灯塔')
  const layout=join(project,'.noven/spatial-layout.json')
  const from='原稿.md',to='已经改名.md'
  mkdirSync(join(project,'.noven'),{recursive:true})
  writeFileSync(join(project,from),'七月的回信')
  writeFileSync(layout,JSON.stringify({['noven.sp3:ws:'+project]:{layout:{'workspace-board':[
    {id:'file-'+from,row:7,col:2,w:6,h:3}
  ]}}}))
  const record=join(support,'close-during-write.log')
  const exit=new Promise(resolve=>instance.process().once('exit',resolve))
  await instance.evaluate(({app},{layout,from,record,location})=>{
    const fs=process.getBuiltinModule('node:fs')
    const until=Date.now()+8000
    function closeOnRename(){
      if(!fs.existsSync(location)){
        if(Date.now()<until)setImmediate(closeOnRename)
        return
      }
      fs.writeFileSync(record,fs.readFileSync(layout,'utf8').includes(from)?'pending':'settled')
      app.quit()
    }
    setImmediate(closeOnRename)
  },{layout,from,record,location:join(project,to)})
  const errorOnly=new Promise((_,reject)=>{
    const transfer=studio.locator('body').evaluate(async (_,{project,path,name})=>{
      const response=await fetch('/api/noven-workspace/files?root='+encodeURIComponent(project),{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'rename',path,name})
      })
      if (!response.ok)throw new Error(await response.text())
    },{project,path:from,name:to})
    transfer.catch(error=>{if(!existsSync(record))reject(error)})
  })
  const until=AbortSignal.timeout(25000)
  const timeout=new Promise((_,reject)=>until.addEventListener('abort',()=>reject(Error('未完成改名时退出'))))
  assert.equal(await Promise.race([exit,errorOnly,timeout]),0)
  assert(!existsSync(join(project,from)))
  assert.equal(readFileSync(join(project,to),'utf8'),'七月的回信')
  const text=readFileSync(layout,'utf8')
  assert(text.includes(to)&&!text.includes(from),text.slice(0,300))
  console.log('文件改名后立即退出，原稿与画布地址一致。发出退出时排版仍指原名',readFileSync(record,'utf8')==='pending')
}
