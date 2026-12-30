import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { entryAction } from './entry-menu.mjs'
import { textDigest } from '../src/protocol/text-digest.ts'

const notes = [
  '潮水退到灯塔外面，旧码头上的石头一块块露出来。'.repeat(6),
  '这是第二行，接下来留一行空白。',
  '',
  'https://example.com/' + 'abcdefgh'.repeat(24),
  '笛声从海面上传来。',
  ...Array.from({length: 60}, (_,i) => '第' + (i + 1) + '次潮汐，航标仍亮着。'),
  '靠岸。', ''
]
const readme = ['# 夜航手册', '', '先看**风向**，再决定要不要离港。', '',
  '## 上船之前', '', '- 核对潮位', '- 检查舷灯', '', '~~~js', 'const port = "渡口"', '~~~', '']
const guide = ['# 潮汐表','','~~~js','const tide = 3','const wind = 4','const sail = "'+'sunset'.repeat(35)+'"','~~~','','终。']
const signalPath = '甲/上卷/靠岸指南.md'
const signals = ['# 靠岸指南', '', '从这里进港。', '靠右舷。', '放下舷梯。']
const guidePath = '甲/上卷/潮汐表.md'
const codePath = '甲/上卷/航标.txt'
const mdPath = '乙/上卷/README.md'

export async function createPages(root) {
  for (const dir of ['甲','乙']) {
    await mkdir(join(root, dir, '上卷'),{recursive:true})
    await writeFile(join(root, dir, '上卷', '邻居' + dir + '.txt'),dir)
    await writeFile(join(root, dir, '上卷', 'README.md'),dir === '甲' ? '# 同名的另一本' : readme.join('\n'))
  }
  await mkdir(join(root, '甲/上卷/素材'))
  await writeFile(join(root,signalPath),signals.join('\n'))
  await writeFile(join(root,'封面.html'),'<title>封面</title>')
  await mkdir(join(root,'.noven'),{recursive:true})
  await writeFile(join(root,'.noven/spatial-layout.json'), JSON.stringify({
    'noven.sp3.faces':{['file-'+signalPath]:{viewPath:'封面.html'}}
  }))
  await writeFile(join(root,guidePath),guide.join('\n'))
  await mkdir(join(root,'航线','西港'),{recursive:true})
  await writeFile(join(root,'航线','.noven.json'),JSON.stringify({theme:{enabled:true,spokes:[]}}))
  await writeFile(join(root,'航线','西港','航灯.md'),'西港')
  await writeFile(join(root,'航线','起点.md'),'正门')
  await writeFile(join(root,codePath),notes.join('\n'))
  await writeFile(join(root,'README'),readme.join('\n'))
}

export async function checkPages({page,s,c,post,root,view,inspectStudioAddress}) {
  const shot = async name => {
    if (process.env.STUDIO_MOTION_SAMPLE) await page.screenshot({path:join(process.env.STUDIO_MOTION_SAMPLE,name+'.png')})
  }
  await view(null,true)
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  await post({kind:'activity',work:{turn:'paper',working:false,waiting:false,end:null,canStop:false,
    edits:[],step:null,reply:''}})
  const open = async (path, lines, start, end = start) => {
    const body = lines.slice(start - 1, end).join('\n')
    await post({kind:'locate',turn:'paper',token:randomUUID(),at:Date.now(),still:true,
      path,read:{start,end,digest:await textDigest(body)}})
    const paper = s.locator('[data-walk-file="'+path+'"][data-phase="read"]')
    try {
      await paper.waitFor()
    } catch(error) {
      await shot('未展开的文稿')
      console.log('未展开',path,await s.locator('[data-entry-path].is-active, [data-entry-path][data-canvas-match], [data-work-path]').evaluateAll(els=>els.map(el=>[el.className,el.dataset.entryPath||el.dataset.workPath])))
      throw error
    }
    return paper
  }
  const onDesk = async (path, neighbor) => {
    await s.locator('.nv-stree-row.is-active[data-entry-path="'+path+'"]').first().waitFor()
    await c.locator('article.sticker[data-id="file-'+neighbor+'"]:not(.morph-out)').waitFor()
    await c.locator('article.sticker[data-id="file-'+path+'"]:not(.morph-out)').waitFor()
  }
  const fits = async (el, description) => {
    const overflow = await el.evaluate(node => node.scrollWidth - node.clientWidth)
    assert.ok(overflow <= 1, description+' 横向超出 '+overflow+' 像素')
  }
  const paper = await open(codePath,notes,2)
  await onDesk(codePath,'甲/上卷/邻居甲.txt')
  const position = async () => {
    await paper.locator('.nv-source-ink mark').waitFor()
    return paper.evaluate(el=>{
      const field=el.querySelector('textarea')
      const top=node=>node.getBoundingClientRect().top
      const row=Object.fromEntries([...el.querySelectorAll('.nv-doc-line-numbers span')].map(n=>[n.textContent,Math.round(top(n))]))
      const cursor=el.ownerDocument.querySelector('.nv-walk-hand .nv-assistant-cursor')
      return {cursor:cursor&&top(cursor),row,mark:top(el.querySelector('.nv-source-ink mark')),line:parseFloat(getComputedStyle(field).lineHeight),
        overflow:field.scrollWidth-field.clientWidth,wrap:field.wrap}
    })
  }
  for (const width of [1180,810,1490]) {
    await page.setViewportSize({width,height:850})
    await page.waitForTimeout(140)
    const {cursor,row,mark,line,overflow,wrap} = await position()
    assert.ok(cursor && Math.abs(cursor - mark) < line, '拉宽收窄后指针仍在选中的这一行，实际 '+cursor+'、'+mark)
    console.log('窗口宽度、行号位置、选中段落',width,JSON.stringify([row[1],row[2],row[3],row[4],row[5],mark,line,overflow]))
    assert.equal(wrap,'soft')
    assert.ok(overflow<=1)
    assert.ok(row[2]-row[1]>=line*2-1)
    assert.ok(Math.abs(row[3]-row[2]-line)<=1)
    assert.ok(Math.abs(row[4]-row[3]-line)<=1)
    assert.ok(row[5]-row[4]>=line*2-1)
    assert.ok(Math.abs(mark-row[2])<line/3)
    await shot('折行'+width)
  }
  const footer=await open(codePath,notes,notes.length-1)
  await footer.locator('.nv-source-ink mark').filter({hasText:'靠岸。'}).waitFor()
  await page.waitForTimeout(120)
  const {row,mark,line}=await position()
  assert.ok(Math.abs(mark-row[notes.length-1])<line/3)
  assert.ok(Math.abs(row[notes.length]-row[notes.length-1]-line)<=1)
  assert.equal(await paper.locator('textarea').inputValue(),notes.join('\n'))
  assert.equal(await readFile(join(root,codePath),'utf8'),notes.join('\n'))
  console.log('中文、无空格长串、空行、尾行在三个宽度下换行且保持原始行号')
  const article = await open(mdPath,readme,3)
  await article.locator('h1').filter({hasText:'夜航手册'}).waitFor()
  await onDesk(mdPath,'乙/上卷/邻居乙.txt')
  await article.locator('strong mark').filter({hasText:'风向'}).waitFor()
  assert.equal(await article.getAttribute('data-walk-view'),'editing')
  await article.locator('.nv-editing-document .bn-editor [data-content-type=bulletListItem]').filter({hasText:'检查舷灯'}).waitFor()
  await shot('说明文档')
  const viewAs = async (from,to)=>{
    await article.getByRole('button',{name:from,exact:true}).click()
    await s.getByRole('menuitem',{name:to,exact:true}).click()
  }
  await viewAs('跟随编辑','原文')
  assert.equal(await article.locator('textarea').inputValue(),readme.join('\n'))
  assert.equal(await article.locator('.nv-source-ink mark').innerText(),readme[2])
  assert.equal(await article.locator('textarea').evaluate(el=>el.readOnly),true)
  await shot('查看原文')
  await viewAs('原文','阅读')
  assert.equal(await article.getAttribute('data-walk-view'),'reading')
  await article.locator('h1').filter({hasText:'夜航手册'}).waitFor()
  assert.equal(await readFile(join(root,mdPath),'utf8'),readme.join('\n'))
  console.log('先读排好的标题、列表和加粗字，随时看原文，回到阅读保留段落')
  await article.getByRole('button',{name:'收起正文，查看所在画布'}).click()
  await article.waitFor({state:'hidden'})
  await view(null,true)
  await c.locator('article.sticker[data-id="file-乙/上卷/邻居乙.txt"]:not(.morph-out)').waitFor()
  await page.waitForTimeout(450)
  assert.equal(await c.locator('article.sticker[data-id="file-甲/上卷/邻居甲.txt"]').count(),0)
  await c.locator('article.is-selected[data-id="file-'+mdPath+'"]').waitFor()
  await shot('收起看到所在画布')
  console.log('树、背景和文件在同一个目录，收起正文直接看到乙的同级文件')
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const home = await open('README',readme,3)
  await home.locator('h1').filter({hasText:'夜航手册'}).waitFor()
  await onDesk('README','灯塔.md')
  await view(null,true)
  await home.waitFor({state:'hidden'})
  await c.locator('article.sticker[data-id="file-乙/上卷/邻居乙.txt"]:not(.morph-out)').waitFor()
  await c.locator('article.is-selected[data-id="file-'+mdPath+'"]').waitFor()
  console.log('根目录的无后缀说明也能排版，退出跟随后回到原来那一页')
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const take = await open(mdPath,readme,3)
  await take.getByRole('button',{name:'接手编辑'}).click()
  await view(null,true)
  await take.waitFor({state:'hidden'})
  const editor = s.locator('.nv-sp-focus-panel[data-work-file] textarea.nv-fp-code-area')
  await editor.waitFor()
  await page.waitForTimeout(300)
  assert.equal(await editor.inputValue(),readme.join('\n'))
  assert.equal(await editor.evaluate(e=>e.readOnly),false)
  assert.equal(await editor.evaluate(e=>e.ownerDocument.activeElement===e),true)
  assert.equal(await editor.evaluate(e=>e.selectionStart),readme[0].length+2)
  await editor.pressSequentially('出发前，')
  const input = readme.join('\n').replace('先看','出发前，先看')
  assert.equal(await editor.inputValue(),input)
  await shot('接手编辑')
  // The first layout load can suspend. A previous jump must not switch a user back to raw text.
  const handover = s.locator('.nv-sp-focus-panel[data-work-file]')
  await handover.getByRole('button',{name:'阅读',exact:true}).click()
  const layout = handover.locator('.bn-editor').first()
  await layout.waitFor({timeout:5000})
  assert.match(await layout.innerText(),/出发前，先看风向/)
  await handover.locator('[data-action=source]').click()
  await editor.waitFor()
  assert.equal(await editor.inputValue(),input)
  console.log('从跟随接手后，单次点击切换阅读和原文，刚写的字保留')
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  await open(codePath,notes,5)
  await onDesk(codePath,'甲/上卷/邻居甲.txt')
  await view(null,true)
  await paper.waitFor({state:'hidden'})
  await editor.waitFor()
  assert.equal(await editor.inputValue(),input)
  await c.locator('article.sticker[data-id="file-乙/上卷/邻居乙.txt"]:not(.morph-out)').waitFor()
  console.log('直接接手在原行落下插入点，去另一个目录跟随后返回保留草稿')
  const regular = s.locator('.nv-sp-focus-panel[data-work-file]')
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const again = await open(mdPath,readme,5)
  await again.getByRole('button',{name:'接手编辑'}).click()
  await view(null,true)
  await editor.waitFor()
  await page.waitForTimeout(350)
  assert.equal(await editor.inputValue(),input)
  assert.equal(await editor.evaluate(e=>e.ownerDocument.activeElement===e),true)
  assert.equal(await editor.evaluate(e=>e.selectionStart),input.indexOf('## 上船之前'))
  console.log('同一文稿已挂在后面，接手落在第五行，第三行的输入仍在')
  await regular.locator('[data-action=close]').click()
  await regular.waitFor({state:'hidden'})
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const program = await open(guidePath,guide,5)
  await program.locator('pre code mark').filter({hasText:'const wind = 4'}).waitFor()
  assert.equal(await program.locator('pre code mark').textContent(),guide[4])
  const highlights = s.locator('.nv-stree-row:is(.is-active,[data-canvas-match])')
  assert.deepEqual(await highlights.evaluateAll(els=>els.map(el=>el.dataset.entryPath)),[guidePath])
  await fits(program.locator('pre'), '跟随时的代码块')
  await shot('代码块中的一行')
  await open(guidePath,guide,8)
  assert.equal(await program.getAttribute('data-walk-view'),'editing')
  await program.locator('.nv-sp-focus-actions small').filter({hasText:/^第 8 行$/}).waitFor()
  const separator=program.locator('.nv-editing-document [data-passage]')
  await program.locator('.nv-editing-document [data-passage]:empty').waitFor()
  assert.equal(await separator.textContent(),'')
  assert.equal(await program.locator('.nv-sp-focus-actions small').innerText(),'第 8 行')
  await view(null,true)
  await program.waitFor({state:'hidden'})
  const jump = (path,line=null,column=null) => post({kind:'visit-file',path,line,column})
  await jump(guidePath,5,7)
  await editor.waitFor()
  assert.equal(await editor.inputValue(),guide.join('\n'))
  await regular.locator('.nv-source-ink mark').filter({hasText:'wind = 4'}).waitFor()
  await onDesk(guidePath,'甲/上卷/邻居甲.txt')
  await fits(editor,'手动打开原文')
  await shot('从对话指定行列')
  const other = '甲/上卷/邻居甲.txt'
  const otherTile = c.locator('article.sticker[data-id="file-'+other+'"]')
  const placeOther = async action => {
    await s.locator('[data-entry-path="'+other+'"] .nv-stree-main').click({button:'right'})
    await (await entryAction(s, '摆放与工作台', action)).click()
  }
  await placeOther('从原桌面收起')
  await otherTile.waitFor({state:'detached'})
  await post({kind:'visit-file', path: other, locateOnly:true})
  await s.getByText('贴纸已收起，已在文件树中定位原件。', {exact:true}).waitFor({timeout:3000})
  await s.locator('.nv-stree-row.is-active[data-entry-path="'+other+'"]').waitFor()
  assert.equal(await otherTile.count(),0)
  assert.equal(await editor.inputValue(),guide.join('\n'))
  await shot('收起贴纸只在树上定位')
  await placeOther('放回原桌面')
  await otherTile.waitFor()
  await post({kind:'visit-file',path:other,locateOnly:true})
  await c.locator('article.is-selected[data-id="file-'+other+'"]').waitFor()
  console.log('贴纸收起时只揭示原件，保留正在看的文稿。放回后定位选中贴纸')
  const drawer = c.locator('#folder-drawer-bg.open')
  await c.locator('[data-id="dir-甲/上卷/素材"] .st-body').dblclick({modifiers:['Alt']})
  await drawer.waitFor()
  await post({kind:'visit-file',path:guidePath,locateOnly:true})
  await drawer.waitFor({state:'hidden',timeout:2800})
  await c.locator('article.is-selected[data-id="file-'+guidePath+'"]').waitFor()
  await s.locator('[data-canvas-match="item"][data-entry-path="'+guidePath+'"]').waitFor()
  console.log('在同一页定位时关掉临时文件夹预览，选中的贴纸不被遮挡')
  await regular.waitFor({state:'hidden'})
  console.log('文稿中的代码只标指定行，空行留在编辑器段落之间，显式链接到第五行第七列')
  await jump(signalPath)
  await regular.locator('[data-program=idle]').waitFor({timeout:4000})
  await jump(signalPath,4,2)
  await editor.waitFor({timeout:4000})
  await regular.locator('.nv-source-ink mark').filter({hasText:'右舷。'}).waitFor()
  assert.equal(await regular.locator('iframe').count(),0)
  await regular.locator('[data-action=close]').click()
  await regular.waitFor({state:'hidden'})
  console.log('平时保留自定义展示，指定行列直接看文稿，不运行程序')
  const revised = [...signals.slice(0,3), '停稳之后，', '收下船票。']
  const updatedPath = join(root,signalPath)
  await writeFile(updatedPath,revised.join('\n'))
  // A read and a write in the very same millisecond cannot establish which came first.
  const {mtimeMs,ctimeMs} = await stat(updatedPath)
  const changed = Math.floor(Math.max(mtimeMs,ctimeMs))
  if (Date.now() <= changed) await page.waitForTimeout(changed - Date.now() + 2)
  assert.ok(Date.now() > changed)
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const updated = await open(signalPath,revised,4)
  await updated.locator('p mark').filter({hasText:revised[3]}).waitFor({timeout:4000})
  assert.equal(await updated.locator('p mark').allTextContents().then(rows=>rows.join('')),revised[3])
  const fetchDoc = '**/api/noven-doc?*'
  let paused
  const hold = async route => {
    if (paused && route.request().method()==='GET' && decodeURIComponent(route.request().url()).includes(signalPath)) {
      await paused.promise
    }
    await route.continue()
  }
  await page.route(fetchDoc,hold)
  const whileReading = async check => {
    paused = Promise.withResolvers()
    try {
      return await check()
    } finally {
      paused.resolve()
      paused = undefined
    }
  }
  await whileReading(async () => {
    await updated.getByRole('button',{name:'接手编辑'}).click()
    await view(null,true)
    await editor.waitFor({timeout:4000})
    await page.waitForTimeout(300)
    assert.equal(await editor.inputValue(),signals.join('\n'))
  })
  await regular.locator('textarea.nv-fp-code-area:focus').waitFor({timeout:4000})
  assert.equal(await editor.inputValue(),revised.join('\n'))
  assert.equal(await editor.evaluate(el=>el.selectionStart),revised.join('\n').indexOf(revised[3]))
  await regular.locator('[data-action=close]').click()
  await regular.waitFor({state:'hidden'})
  console.log('同一段中的相邻两行只标目标行，延后取回新稿仍落到刚才的原文')

  const next = [...revised.slice(0,3), '新的靠岸地点。', '带好行李。']
  await whileReading(async () => {
    await writeFile(updatedPath,next.join('\n'))
    await jump(signalPath,4,3)
    await editor.waitFor({timeout:4000})
    await page.waitForTimeout(320)
    assert.equal(await editor.inputValue(),revised.join('\n'))
    assert.equal(await regular.locator('.nv-source-ink mark').count(),0,'行号链接不要标记缓存里的旧字')
  })
  await regular.locator('.nv-source-ink mark').filter({hasText:'靠岸地点。'}).waitFor({timeout:4000})
  assert.equal(await editor.inputValue(),next.join('\n'))
  await regular.locator('[data-action=close]').click()
  await regular.waitFor({state:'hidden'})
  console.log('点击行号遇到原件有变化，只在刷新后的正文上标记第四行第三列')
  const handPicked = await whileReading(async () => {
    await jump(signalPath,4,3)
    await editor.waitFor({timeout:4000})
    await editor.click({position:{x:16,y:9}})
    return editor.evaluate(el=>el.selectionStart)
  })
  const request = await regular.getAttribute('data-source-key')
  await s.locator('.nv-sp-focus-panel[data-read-for="'+request+'"]').waitFor({timeout:4000})
  await page.waitForTimeout(240)
  assert.equal(await regular.locator('.nv-source-ink mark').count(),0)
  assert.equal(await editor.evaluate(el=>el.selectionStart),handPicked)
  await regular.locator('[data-action=close]').click()
  await regular.waitFor({state:'hidden'})
  await page.unroute(fetchDoc,hold)
  console.log('用户已点正文，迟到的行号定位不再抢走插入点')
  await jump('航线')
  await c.locator('#sky-cap').waitFor()
  await c.locator('article[data-id="file-航线/起点.md"]').waitFor()
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const port=await open('航线/西港/航灯.md',['西港'],1)
  await c.locator('article.sticker[data-id="file-航线/西港/航灯.md"]:not(.morph-out)').waitFor()
  await view(null,true)
  await port.waitFor({state:'hidden'})
  await c.locator('article.sticker[data-id="file-航线/起点.md"]:not(.morph-out)').waitFor()
  await c.locator('#sky-cap').click()
  await c.locator('#sky-in').fill('潮汐表')
  await c.locator('#sky-pop .sp-row').filter({hasText:'潮汐表'}).first().click()
  await regular.locator('.bn-editor').first().waitFor()
  await onDesk(guidePath,'甲/上卷/邻居甲.txt')
  const block = regular.locator('.bn-editor pre').first()
  await block.waitFor({timeout:4000})
  await fits(block,'排版文稿代码块')
  await fits(regular.locator('.nv-doc-bn'),'排版文稿')
  await shot('从主题搜索到另一目录')
  console.log('主题内切换工作台并还原，跨目录搜索打开排好版的原件，树与背景同步')
  await regular.locator('[data-action=close]').click()
  await regular.waitFor({state:'hidden'})
  const lastLine = notes.length - 1
  const final = notes.with(lastLine-1,'靠右边的码头停船。').join('\n')
  const withCrlf = text => text.replaceAll('\n','\r\n')
  await writeFile(join(root,codePath),withCrlf(final))
  await post({kind:'view',canvasExposed:true,visible:true,following:true})
  const { ctimeNs, mtimeNs } = await stat(join(root, codePath), { bigint: true })
  const at = Number((mtimeNs > ctimeNs ? mtimeNs : ctimeNs) / 1000000n)
  const directoryId = await page.evaluate(() => window.project.directoryId)
  const id = 'pier'
  const proof = await inspectStudioAddress({root, directoryId, changes: [{id, path:codePath, witnessedAt:at}]})
  const original = proof?.originals.find(row => row.id === id && row.path === codePath)?.file
  assert.ok(original, '同一毫秒内的修改须先核对原件和版本')
  const edit = {
    id,path:codePath,at,original,added:1,removed:1,clipped:false,changeKind:'edited',
    lines:[{kind:'del',text:notes[lastLine-1],line:lastLine},{kind:'add',text:'靠右边的码头停船。',line:lastLine}]
  }
  await post({kind:'activity',work:{turn:'paper',working:false,waiting:false,end:null,canStop:false,
    edits:[edit],step:null,reply:''}})
  await post({kind:'locate',turn:'paper',token:randomUUID(),at:edit.at,
    path:codePath,edit:{id:edit.id,region:0}})
  const selecting = s.locator('[data-walk-file="'+codePath+'"][data-phase=select]')
  await selecting.waitFor()
  assert.equal(await selecting.locator('textarea').inputValue(),notes.join('\n'))
  await selecting.getByRole('button',{name:'接手编辑'}).click()
  await view(null,true)
  await editor.waitFor()
  assert.equal(await editor.inputValue(),final)
  await regular.locator('textarea.nv-fp-code-area:focus').waitFor({timeout:3500})
  assert.equal(await editor.evaluate(el=>el.selectionStart),final.indexOf('右边的码头'))
  assert.ok(await editor.evaluate(el=>el.scrollTop>0))
  await onDesk(codePath,'甲/上卷/邻居甲.txt')
  const caretMark = regular.locator('.nv-source-ink mark').filter({hasText:'右边的码头停船。'})
  await caretMark.waitFor()
  await shot('删字前直接接手')
  assert.equal(await readFile(join(root,codePath),'utf8'),withCrlf(final))
  await page.setViewportSize({width:810,height:850})
  await fits(editor,'接手后窄窗的原文')
  const typed = final.replace('靠右','靠最右')
  await page.keyboard.insertText('最')
  assert.equal(await editor.inputValue(),typed)
  await caretMark.waitFor({state:'detached'})
  const save = regular.getByRole('button',{name:'保存',exact:true})
  await editor.press('Control+s')
  await save.waitFor({state:'hidden'})
  assert.equal(await readFile(join(root,codePath),'utf8'),withCrlf(typed))
  console.log('旧字选中时接手第六十六行，窄窗输入一个字并保存，原件只多一个字、行号和回车换行符不变')
}
