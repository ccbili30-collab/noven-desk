import assert from 'node:assert/strict'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'

/** The real desktop provider starts only after the author has moved to another project. */
export async function checkBackground({home,page,studio,editor,canvas,project,openFolder,save}) {
  const other=join(home,'海岛')
  mkdirSync(other)
  writeFileSync(join(other,'灯塔.md'),'岛上')
  const file=canvas.locator('article[data-id="file-灯塔.md"]').first()
  const ready=async name=>{
    const path=join(home,name)
    for(let i=0;i<175;i++){
      if(existsSync(join(home,'check-failure')))throw new Error(readFileSync(join(home,'check-failure'),'utf8'))
      if(existsSync(path))return readFileSync(path,'utf8')
      await pause(80)
    }
    throw new Error('未等到 '+name)
  }
  await file.click()
  await canvas.locator('article.is-selected[data-id="file-灯塔.md"]').waitFor()
  await editor.click()
  await page.keyboard.insertText('把选中的灯塔贴纸改名为潮汐镇的灯塔')
  await page.locator('[data-studio-key]:visible').last().click()
  await ready('agent-waiting')
  await studio.locator('.nv-work-modes').click()
  const groups=studio.locator('.nv-work-threads')
  await groups.locator('.nv-work-thread[aria-current=page]').waitFor({timeout:3200})
  await openFolder(other)
  await groups.locator('[data-here="true"]').filter({hasText:'海岛'}).waitFor({timeout:4000})
  await file.waitFor({timeout:4000})
  await pause(320)
  await save('01-切到海岛')
  writeFileSync(join(home,'allow-start'),'ok')
  const report=JSON.parse(await ready('board-saved'))
  assert.equal(report.selected,'file-灯塔.md')
  const layout=folder=>join(folder,'.noven/spatial-layout.json')
  assert.equal(readFileSync(join(project,'灯塔.md'),'utf8'),'潮汐')
  assert.equal(readFileSync(join(other,'灯塔.md'),'utf8'),'岛上')
  assert.match(readFileSync(layout(project),'utf8'),/潮汐镇的灯塔/)
  assert.ok(!existsSync(layout(other))||!readFileSync(layout(other),'utf8').includes('潮汐镇的灯塔'))
  assert.equal(await canvas.getByText('潮汐镇的灯塔',{exact:true}).count(),0)
  await save('02-后台保存')
  const prior=groups.locator('section').filter({hasText:'潮汐镇'})
  await prior.locator('[data-action=expand]').click()
  await prior.locator('.nv-work-thread').first().click()
  await canvas.getByText('潮汐镇的灯塔',{exact:true}).first().waitFor({timeout:6000})
  await editor.waitFor({timeout:4000})
  await pause(550)
  await save('03-回到潮汐镇')
  await canvas.locator('#grid-board').focus()
  await page.keyboard.press('Meta+z')
  for(let i=0;i<60 && readFileSync(layout(project),'utf8').includes('潮汐镇的灯塔');i++)await pause(70)
  assert.doesNotMatch(readFileSync(layout(project),'utf8'),/潮汐镇的灯塔/)
  await save('04-在原处撤销')
  console.log('发话后先换项目，再开场、读取、后台保存、从会话返回、撤销。两个同名原件分别核对通过。')
}
