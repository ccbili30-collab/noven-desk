import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

async function project(t) {
  const data = await profile()
  t.after(() => data.dispose())
  const { request, root } = await data.start()
  const act = async (op, path, fields = {}) => {
    const res = await request('noven-workspace/files?root=' + encodeURIComponent(root), { op, path, ...fields })
    const body = await res.json()
    assert.ok(res.ok, JSON.stringify(body))
    return body
  }
  return { act, root, request }
}
test('promoting a folder adds only its declaration, new rooms create only requested folders', async (t) => {
  const { act, root } = await project(t)
  await mkdir(join(root, '海岛', '海报'), { recursive: true })
  await writeFile(join(root, '海岛', '信.md'), '昨天的信')
  await act('promote_theme', '海岛')
  assert.deepEqual((await readdir(join(root, '海岛'))).sort(), ['.noven.json', '信.md', '海报'].sort())
  assert.equal(await readFile(join(root, '海岛', '信.md'), 'utf8'), '昨天的信')
  await act('create_theme', '灯塔', { spokes: ['插图'] })
  assert.deepEqual((await readdir(join(root, '灯塔'))).sort(), ['.noven.json', '插图'])
})
import {rename} from 'node:fs/promises'
import {sourceModule} from './source-module.mjs'
async function readDesk(t, root) {
  const {workspaceCanvas}=await sourceModule(t,'ledger/desk-actions.ts')
  return (room, desk, ops) => workspaceCanvas(root, { op: ops ? 'arrange' : 'get_state', room, desk, ops })
}

test('promoted rooms expose visible direct folders in both existing and new projects, retaining order and explicit opt-outs', async t => {
  const { act, root, request } = await project(t)
  const read = await readDesk(t, root)
  const room = join(root, 'noven')
  const tabs = async () => (await read('noven')).caps.map(item => item.folderPath)
  for (const part of ['assets/images', 'src', 'tests', 'private', 'node_modules', 'other']) {
    await mkdir(join(room, part), { recursive: true })
  }
  await act('present', 'noven/private', { view: 'hidden' })
  await act('promote_theme', 'noven/other')
  const promoted = await act('promote_theme', 'noven')
  assert.deepEqual(promoted.spokes, ['assets', 'src', 'tests'])
  assert.equal((await read('noven')).desk, 'noven')
  const file = join(room, '.noven.json')
  const legacy = JSON.stringify({ view: { private: 'hidden' }, theme: { enabled: true, spokes: [] } })
  await writeFile(file, legacy)
  assert.deepEqual(await tabs(), ['noven/assets', 'noven/src', 'noven/tests', 'noven'])
  assert.equal(await readFile(file, 'utf8'), legacy, 'reading a legacy room is side-effect-free')
  await act('reorder_spoke', 'noven/tests', { before: 'assets' })
  await act('set_spoke', 'noven/assets', { connected: false })
  await rename(join(room, 'assets'), join(room, 'resources'))
  await mkdir(join(room, 'assets'))
  assert.deepEqual(await tabs(), ['noven/tests', 'noven/src', 'noven/assets', 'noven'])
  assert.ok((await read('noven', 'noven')).canvas_layout.some(item => item.path === 'noven/resources'))
  await act('rename', 'noven/resources', { name: 'media' })
  assert.ok(!(await tabs()).includes('noven/media'))
  const fileId = async path => {
    const listing = await (await request('noven-workspace/files?root=' + encodeURIComponent(root))).json()
    return listing.entries.find(item => item.path === path).fileId
  }
  const dirId = await fileId('noven/media')
  const move = await act('move_into_folder','noven/media',{from:'noven/media', fileId:dirId, toDir:'',offerUndo:true})
  await act('move_into_folder',move.path,{from:move.path, fileId:dirId, toDir:'noven',undoMove:move.undoMove})
  assert.ok(!(await tabs()).includes('noven/media'), 'undo preserves the opted-out folder')
  const trash = async fields => {
    const response = await request('noven-spatial/trash', {projectDir:root, ...fields})
    assert.equal(response.status, 200)
    return (await response.json()).items
  }
  const [discarded] = await trash({op:'trash',paths:['noven/media'],fileIds:[dirId]})
  await trash({op:'restore',id:discarded.id})
  assert.ok(!(await tabs()).includes('noven/media'), 'restoring the original retains the opt-out')
  await act('set_spoke', 'noven/media', { connected: true })
  assert.deepEqual(await tabs(), ['noven/tests', 'noven/src', 'noven/assets', 'noven/media', 'noven'])
})

test('the last desk belongs to the room itself, follows direct files, and is also readable by the assistant', async (t) => {
  const { act, root } = await project(t)
  const read = await readDesk(t, root)
  await act('create_theme', '海岛', { spokes: ['手记'] })
  await mkdir(join(root, '海岛', '草稿'))
  await writeFile(join(root, '海岛', '手记', '灯塔.md'), '海')
  await writeFile(join(root, '海岛', '信.md'), '风')
  let room = await read('海岛')
  assert.deepEqual(
    room.caps.map((c) => c.folderPath),
    ['海岛/手记', '海岛/草稿', '海岛'],
  )
  const listed = async (landing) => (await read('海岛', landing)).canvas_layout.map((x) => x.path).sort()
  assert.deepEqual(await listed('海岛'), ['海岛/草稿', '海岛/手记', '海岛/信.md'].sort())
  assert.deepEqual(await listed('海岛/手记'), ['海岛/手记/灯塔.md'])
  await rename(join(root, '海岛', '信.md'), join(root, '海岛', '新信.md'))
  await act('set_spoke', '海岛/手记', { connected: false })
  await act('rename', '海岛/草稿', { name: '早稿' })
  assert.deepEqual(await listed('海岛'), ['海岛/早稿', '海岛/手记', '海岛/新信.md'].sort())
  assert.deepEqual(
    (await read('海岛')).caps.map((c) => c.folderPath),
    ['海岛/早稿', '海岛'],
  )
  await act('present', '海岛', { view: 'tree' })
  assert.equal(
    (await read()).canvas_layout.some((row) => row.path === '海岛'),
    false,
  )
  assert.equal(
    (await read()).folders.some((row) => row.path === '海岛'),
    true,
  )
  await act('present', '海岛', { view: 'file' })
  assert.equal((await read()).canvas_layout.filter((row) => row.path === '海岛').length, 1)
})

test('moving and copying a furnished room into a second room keeps its tail and presentation independent', async (t) => {
  const { act, root } = await project(t)
  const desk = await readDesk(t, root)
  await act('create_theme', '海岛')
  await act('create_theme', '故事')
  await writeFile(join(root, '海岛', '潮汐.md'), '早晨')
  await desk('海岛', '海岛', [
    { kind: 'place', id: 'file-海岛/潮汐.md', col: 1, row: 5, w: 4, h: 2 },
    { kind: 'web', title: '天气', url: 'https://example.org/weather', col: 5, row: 0, w: 6, h: 4 },
  ])
  async function check(name) {
    const page = await desk(name, name)
    const file = page.canvas_layout.find((x) => x.path === name + '/潮汐.md')
    assert.deepEqual([file?.col, file?.row], [1, 5])
    const site = page.canvas_layout.find((x) => x.title === '天气')
    assert.ok(site)
    return site.id
  }
  const first = await check('海岛')
  const copy = await act('duplicate', '海岛', { toDir: '故事' })
  assert.notEqual(await check(copy.path), first)
  await act('move_into_folder', '海岛', { from: '海岛', toDir: '故事' })
  assert.equal(await check('故事/海岛'), first)
  assert.equal((await desk(undefined, '故事/海岛')).desk, '故事/海岛')
})
test('a loose original can cross a room, be arranged there and return to the hall', async (t) => {
  const { act, root } = await project(t)
  const desk = await readDesk(t, root)
  await act('create_theme', '海岛')
  await writeFile(join(root, '信.md'), '落日')
  const place = async (room, path) =>
    desk(room, room, [{ kind: 'place', id: 'file-' + path, col: 4, row: 3, w: 3, h: 3 }])
  await place('', '信.md')
  await act('move_into_folder', '信.md', { from: '信.md', toDir: '海岛' })
  await desk('海岛', '海岛', [{ kind: 'place', id: 'file-海岛/信.md', col: 1, row: 2, w: 5, h: 2 }])
  await act('move_into_folder', '海岛/信.md', { from: '海岛/信.md', toDir: '' })
  const msg = (await desk()).canvas_layout.find((x) => x.path === '信.md')
  // The hall already has the room cover. Returning items start below occupied rows.
  assert.deepEqual([msg?.w, msg?.h], [5, 2])
  assert.ok(msg.row >= 3)
  assert.equal((await desk('海岛')).canvas_layout.length, 0)
})

test('a move receipt restores only that original, its position and its connected tab',async(t)=>{
 const {act,root,request}=await project(t)
 const route='noven-workspace/files?root='+encodeURIComponent(root)
 const desk=await readDesk(t,root)
 const entry=async path=>(await (await request(route)).json()).entries.find(e=>e.path===path).fileId
 await act('create_theme','海岛',{spokes:['相片','手记']})
 await act('create_dir','纸袋')
 await writeFile(join(root,'信.md'),'落日')
 await desk('','',[{kind:'place',id:'file-信.md',col:4,row:6,w:3,h:2}])
 const move=async from=>{
   const fileId=await entry(from)
   const result=await act('move_into_folder',from,{from,fileId,toDir:'纸袋',toDirId:await entry('纸袋'),offerUndo:true})
   assert.equal(typeof result.undoMove,'string')
   return {op:'move_into_folder',from:result.path,fileId,toDir:from.includes('/')?'海岛':'',undoMove:result.undoMove}
 }
 const file=await move('信.md')
 await writeFile(join(root,'信.md'),'有人同名')
 assert.equal((await request(route,file)).status,409)
 assert.equal(await readFile(join(root,'信.md'),'utf8'),'有人同名')
 assert.equal(await readFile(join(root,'纸袋/信.md'),'utf8'),'落日')
 await rename(join(root,'信.md'),join(root,'来信.md'))
 assert.equal((await request(route,file)).status,200)
 const msg=(await desk()).canvas_layout.find(x=>x.path==='信.md')
 assert.deepEqual([msg?.col,msg?.row,msg?.w,msg?.h],[4,6,3,2])
 const second=await move('信.md')
 assert.equal((await request(route,file)).status,409,'spent receipt cannot be replayed')
 await rename(join(root,'纸袋/信.md'),join(root,'纸袋/原信.md'))
 await writeFile(join(root,'纸袋/信.md'),'另一封信')
 assert.equal((await request(route,{...second,fileId:await entry('纸袋/信.md')})).status,409)
 assert.equal(await readFile(join(root,'纸袋/信.md'),'utf8'),'另一封信')
 const receipt=await move('海岛/相片')
 const tabs=async()=>JSON.parse(await readFile(join(root,'海岛/.noven.json'),'utf8')).theme.spokes
 assert.deepEqual(await tabs(),['手记'])
 assert.equal((await request(route,receipt)).status,200)
 assert.deepEqual(await tabs(),['相片','手记'])
 const stale=await move('海岛/相片')
 await rename(join(root,'海岛'),join(root,'旧址'))
 await mkdir(join(root,'海岛'))
 assert.equal((await request(route,stale)).status,409)
 assert.deepEqual(await readdir(join(root,'海岛')),[])
})

test('the first connected desk can be discarded, read and restored at tab number zero',async t=>{
 const {act,root,request}=await project(t)
 await act('create_theme','海岛',{spokes:['手记']})
 await writeFile(join(root,'海岛/手记/日记.txt'),'未寄出的信')
 const inventory=await (await request('noven-workspace/files?root='+encodeURIComponent(root))).json()
 const chosen=inventory.entries.find(e=>e.path==='海岛/手记')
 const trash=async body=>{
   const response=await request('noven-spatial/trash'+(body?'':'?projectDir='+encodeURIComponent(root)),body?{projectDir:root,...body}:undefined)
   const result=await response.json()
   assert.equal(response.status,200,JSON.stringify(result))
   return result.items
 }
 await trash({op:'trash',paths:[chosen.path],fileIds:[chosen.fileId]})
 const [row]=await trash()
 assert.equal(row.originPath,chosen.path)
 assert.equal(row.position,0)
 await trash({op:'restore',id:row.id})
 assert.deepEqual(await trash(),[])
 assert.deepEqual(JSON.parse(await readFile(join(root,'海岛/.noven.json'),'utf8')).theme.spokes,['手记'])
 assert.equal(await readFile(join(root,'海岛/手记/日记.txt'),'utf8'),'未寄出的信')
})
test('a connected desk keeps one layout through promotion, moving with undo and an external move', async t => {
  const {act,root,request}=await project(t)
  const desk=await readDesk(t,root)
  const room='海岛', child='海岛/手记', from=child+'/信.md', cap='dir-'+child
  await act('create_theme',room,{spokes:['手记']})
  await act('create_theme','远洋')
  await writeFile(join(root,from),'风向')
  const layout=join(root,'.noven/spatial-layout.json')
  const place=(where,row,w)=>desk(where,child,[{kind:'place',id:'file-'+from,col:1,row,w,h:2}])
  await place(room,4,4)
  await desk(room,child,[{kind:'web',title:'潮汐',url:'https://example.com/tide',col:6,row:0,w:5,h:4}])
  const before=await readFile(layout,'utf8')
  await act('promote_theme',child)
  const check=async(parent,row,w)=>{
    const tiles=(await desk(parent,child)).canvas_layout
    assert.equal(tiles.filter(e=>e.title==='潮汐').length,1)
    const file=tiles.find(e=>e.path===from)
    assert.deepEqual([file?.col,file?.row,file?.w],[1,row,w])
  }
  await check(child,4,4)
  assert.equal(await readFile(layout,'utf8'),before,'opening a promoted desk does not rewrite the layout')
  await place(child,7,3)
  const active=JSON.parse(await readFile(layout,'utf8'))
  assert.ok(!active['noven.sp3:dir:'+room]?.layout[cap])
  await act('demote_theme',child)
  await check(room,7,3)
  await act('promote_theme',child)
  await check(child,7,3)
  const old=JSON.parse(before)['noven.sp3:dir:'+room].layout[cap].filter(e=>e.id==='file-'+from)
  // Earlier clients may already have left a stale row on the former desk.
  async function stale() {
    const store=JSON.parse(await readFile(layout,'utf8'))
    store['noven.sp3:dir:'+room].layout[cap]=old
    await writeFile(layout,JSON.stringify(store))
  }
  await stale()
  const route='noven-workspace/files?root='+encodeURIComponent(root)
  const entry=async path=>(await (await request(route)).json()).entries.find(e=>e.path===path).fileId
  const fileId=await entry(from)
  const receipt=await act('move_into_folder',from,{from,fileId,toDir:'远洋',toDirId:await entry('远洋'),offerUndo:true})
  assert.equal(typeof receipt.undoMove,'string')
  assert.equal((await desk('远洋')).canvas_layout.find(e=>e.path===receipt.path)?.w,3)
  await act('move_into_folder',receipt.path,{from:receipt.path,fileId,toDir:child,undoMove:receipt.undoMove})
  await check(child,7,3)
  await stale()
  await rename(join(root,from),join(root,'信.md'))
  const projectItems=(await desk()).canvas_layout.filter(e=>e.path==='信.md')
  assert.deepEqual(projectItems.map(e=>e.w),[3])
  assert.deepEqual((await desk(child,child)).canvas_layout.map(e=>e.title),['潮汐'])
  assert.equal(await readFile(join(root,'信.md'),'utf8'),'风向')
})
