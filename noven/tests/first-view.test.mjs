import assert from 'node:assert/strict'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { profile } from './support.mjs'
import { sourceModule } from './source-module.mjs'

test('first paint holds a missing original apart from a namesake until the complete listing finds it', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const { request, root } = await data.start()
  const url = 'noven-workspace/files?root=' + encodeURIComponent(root)
  await mkdir(join(root, '资料'))
  await writeFile(join(root, '旧稿.md'), '原件')
  const original = (await (await request(url)).json()).entries.find(row => row.path === '旧稿.md')
  const key = 'noven.sp3:ws:' + root
  const store = {
    'noven.sp3.owners': { '旧稿.md': original.fileId },
    [key]: { layout: { 'workspace-board': [{ id: 'file-旧稿.md', col: 0, row: 0, w: 4, h: 2 }] } },
  }
  await mkdir(join(root, '.noven'), { recursive: true })
  const file = join(root, '.noven/spatial-layout.json')
  await writeFile(file, JSON.stringify(store))
  await rename(join(root, '旧稿.md'), join(root, '新稿.md'))
  await writeFile(join(root, '旧稿.md'), '新建同名')
  const first = await (await request(url + '&layout=1&near=')).json()
  assert(first.preview)
  assert.match(first.layout, /file-\.noven\/unavailable\//u)
  const complete = await (await request(url + '&layout=1')).json()
  assert.equal(JSON.parse(complete.layout)[key].layout['workspace-board'][0].id, 'file-新稿.md')
  assert.equal((await request(url + '&layout=1&since=' + complete.revision)).status, 304)
  assert(!Object.hasOwn(await (await request(url)).json(), 'layout'))
  await writeFile(file, '{}')
  const changed = await request(url + '&layout=1&since=' + complete.revision)
  assert.equal(changed.status, 200)
  assert.equal((await changed.json()).layout, '{}')
})

test('opening a link lists its parents and siblings, independently of the full tree', async t => {
  const data=await profile()
  t.after(()=>data.dispose())
  const {request,root}=await data.start()
  const url = 'noven-workspace/files?root='+encodeURIComponent(root)
  const near = (path)=>request(url+'&near='+encodeURIComponent(path))
  const path='设计/插画/封面.html'
  await mkdir(join(root,'设计/插画'),{recursive:true})
  await mkdir(join(root,'构建/产物'),{recursive:true})
  await writeFile(join(root,path),'<title>封面</title>')
  await writeFile(join(root,'构建/产物/另一项.md'),'另一项')
  await writeFile(join(root,'设计/插画/说明.md'),'封面的说明')
  const hall = await (await near('')).json()
  assert(hall.preview)
  assert(hall.entries.every(row=>!row.path.includes('/')))
  const target = await (await near(path)).json()
  assert(target.preview)
  assert(target.entries.some(row=>row.path==='设计/插画/说明.md'))
  assert(!target.entries.some(row=>row.path.startsWith('构建/')))
  const original=target.entries.find(row=>row.path===path)
  assert(original.fileId)
  const tree=await (await request(url+'&since='+target.revision)).json()
  assert(!tree.preview)
  assert.equal(tree.entries.find(row=>row.path===path).fileId,original.fileId)
  assert(tree.entries.some(row=>row.path==='构建/产物/另一项.md'))
  assert.equal((await near('../外面')).status,400)
  assert((await request(url,{op:'present',path:'设计',view:'hidden'})).ok)
  const hidden=await (await near(path)).json()
  assert(hidden.entries.some(row=>row.hidden&&row.path==='设计'))
  assert(!hidden.entries.some(row=>row.path===path))
})

test('an old scan cannot remove a just-opened file or take back a different desk',async t=>{
  const { workspaceSource, bindWorkspaceCache }=await sourceModule(t,'frontend/workspace-api.ts')
  const pending=[],cached=[]
  t.mock.method(globalThis,'fetch',url=>new Promise(resolve=>pending.push({url,resolve})))
  const respond=async(part,data)=>{
    const {url,resolve}=pending.shift()
    assert(url.includes(part),url)
    resolve(Response.json({revision:'one',scope:'/one',...data}))
    await new Promise(resolve=>setImmediate(resolve))
  }
  bindWorkspaceCache({write:id=>cached.push(id)})
  let root='/one'
  const source=workspaceSource(()=>({root,scope:root}))
  t.after(source.subscribe(()=>{}))
  const folder={path:'文件',fileId:'folder',dir:true}
  const work={path:'文件/封面.html',fileId:'mine',changedAt:1}
  await respond('&near=',{entries:[folder],preview:true})
  const signal=new AbortController().signal
  source.refresh()
  assert.equal(pending.length,1)
  const request=source.locate(root,work.path,signal)
  pending.reverse()
  await respond(encodeURIComponent(work.path),{entries:[folder,work],preview:true})
  assert.equal(await request,'found')
  await respond('root=',{entries:[folder]})
  assert.equal(source.getSnapshot().entries.length,2)
  assert.deepEqual(cached,[])
  await respond('root=',{entries:[folder,work]})
  assert.deepEqual(cached,['/one'])
  const stale=source.locate(root,work.path,signal)
  root='/two'
  source.refresh()
  await respond('near=',{entries:[work]})
  assert.equal(await stale,undefined)
  await respond('root=%2Ftwo',{entries:[],scope:root})
  assert.deepEqual(source.getSnapshot().entries,[])
  assert.deepEqual(cached,['/one','/two'])
})

test('entering a folder fills its own level without triggering an automatic full scan, and never overwrites a newer full refresh',async t=>{
  const {workspaceSource}=await sourceModule(t,'frontend/workspace-api.ts')
  const pending=[]
  t.mock.method(globalThis,'fetch',url=>new Promise(resolve=>pending.push({url,resolve})))
  const respond=async(index,data)=>{
    const [{url,resolve}]=pending.splice(index,1)
    resolve(Response.json({revision:'sample',scope:'/one',...data}))
    await new Promise(done=>setImmediate(done))
    return url
  }
  const source=workspaceSource(()=>({root:'/one',scope:'/one'}))
  t.after(source.subscribe(()=>{}))
  const folder={path:'封面',fileId:'old',dir:true}
  const other={path:'资料',fileId:'other',dir:true}
  const work={path:'封面/新稿.md',fileId:'mine'}
  const signal=new AbortController().signal
  await respond(0,{entries:[folder,other],preview:true})
  // First paint stays shallow: no automatic full traversal is queued right after near='' returns.
  assert.equal(pending.length,0)
  const attempt=source.readFolder('/one','封面',signal)
  const url=await respond(0,{entries:[folder,other,work],preview:true})
  assert(url.endsWith('near='+encodeURIComponent('封面')))
  await attempt
  assert.deepEqual(source.getSnapshot().entries,[folder,other,work])
  assert.equal(source.peek('/one'),undefined)
  await source.readFolder('/one','封面',signal)
  assert.equal(pending.length,0)
  source.refresh()
  assert.equal(pending.length,1)
  const late=source.readFolder('/one','资料',signal)
  const replacement={...other,fileId:'replacement'}
  await respond(0,{entries:[folder,replacement]})
  await respond(0,{entries:[folder,other,{path:'资料/原稿.md',fileId:'gone'}]})
  await late
  assert.deepEqual(source.getSnapshot().entries,[folder,replacement])
  assert.equal(pending.length,0)
})

test('build artifact directories are excluded and layout reads never implicitly run a full scan for missing paths', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const { request, root } = await data.start()
  const url = 'noven-workspace/files?root=' + encodeURIComponent(root)
  for (const dir of ['dist', 'build', 'out', 'target', 'release', 'Pods', 'DerivedData', 'vendor', 'coverage']) {
    await mkdir(join(root, dir), { recursive: true })
    await writeFile(join(root, dir, 'artifact.js'), 'generated')
  }
  await writeFile(join(root, '原稿.md'), '正文')
  const full = await (await request(url)).json()
  assert.deepEqual(full.entries.map(row => row.path), ['原稿.md'])
  const original = full.entries[0]
  const key = 'noven.sp3:ws:' + root
  await mkdir(join(root, '.noven'), { recursive: true })
  await writeFile(join(root, '.noven/spatial-layout.json'), JSON.stringify({
    'noven.sp3.owners': { '原稿.md': original.fileId },
    [key]: { layout: { 'workspace-board': [{ id: 'file-原稿.md', col: 0, row: 0, w: 4, h: 2 }] } },
  }))
  await rename(join(root, '原稿.md'), join(root, '搬走.md'))
  // Direct document read holds the missing path without triggering an implicit full inventory scan.
  const doc = await (await request('noven-doc?root=' + encodeURIComponent(root) + '&path=' + encodeURIComponent('.noven/spatial-layout.json'))).json()
  assert.match(doc.content, /file-\.noven\/unavailable\//u)
})

test('conversation suggestions strip attachment markers and leave names and unicode intact', async t => {
  const {suggestedThreadLabel:name}=await sourceModule(t,'protocol/thread-label.ts')
  assert.equal(name('[Image #1] ## 改一下 **封面**，再看 [这个](file:///tmp/demo)'), '改一下 封面，再看 这个')
  assert.equal(name('[附件 1]   [视频 #2]'),'')
  assert.equal(name('#### **[这只小鸟](a.svg)**   \n这是 `A_B`'),'这只小鸟 这是 A_B')
  assert.equal(name('New chat'),'')
  assert.equal(name(undefined),'')
  assert.equal(name('🌿'.repeat(81)),'🌿'.repeat(80))
})
