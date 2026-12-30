import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const {outputFiles}=await build({
  absWorkingDir:resolve(import.meta.dirname,'..'),tsconfig:'tsconfig.json',
  bundle:true,platform:'node',format:'esm',write:false,
  stdin:{resolveDir:resolve(import.meta.dirname,'../src/frontend'),contents:`
    export {cloneSource,cloneName,validCloneName} from '../protocol/clone-source.ts'
    export {remoteFolders} from './project-locations.ts'
    export {planCovers,covers} from './assistant/shelf-covers.ts'
    export {shelfOrder,moveProject,restoreShelf,adoptPlaces,arrangeProject} from './assistant/shelf-order.ts'
    export {returnAddress} from './canvas/work-address.ts'
  `},
})
const {planCovers,covers,cloneSource,cloneName,validCloneName,shelfOrder,moveProject,restoreShelf,adoptPlaces,arrangeProject,remoteFolders,returnAddress}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('default covers fill the palette before repeating and preserve explicit and offline choices',()=>{
  const ids = Array.from({length:18},(_,i)=>String(i))
  const saved = new Map([['17','0'],['9','-1'],['12','1.5']])
  const read = id=>saved.get(id)??''
  const plan = planCovers(ids,read)
  assert.equal(new Set(plan.byId.values()).size,ids.length)
  assert.equal(plan.byId.get('17'),0)
  assert.equal(plan.fresh.length,17)
  for(const id of plan.fresh)saved.set(id,String(plan.byId.get(id)))
  const reordered = planCovers([...ids].reverse(),read)
  assert.deepEqual(reordered.byId,plan.byId)
  assert.deepEqual(reordered.fresh,[])
  const more = planCovers([...ids,...ids.map(id=>'work'+id)],read)
  for (const i of covers.keys()) assert.equal([...more.byId.values()].filter(x=>x===i).length,2)
  saved.set('3','0')
  assert.equal(planCovers(ids,read).byId.get('3'),0)
})

test('clone addresses stay on the intended host and a decoded name cannot escape the destination',()=>{
  const git='git@example.invalid:team/archive.git'
  assert.equal(cloneSource(git,false),git)
  assert.equal(cloneSource('https://user:secret@example.invalid/x.git',false),undefined)
  assert.equal(cloneSource('--help',true),undefined)
  const url='file:///tmp/%E5%8E%9F%E5%BA%93.git'
  assert.equal(cloneSource(url,false),undefined)
  assert.equal(cloneSource(url,true),url)
  assert.equal(cloneName(url),'原库')
  assert.equal(cloneName('https://example.invalid/a/%2Fetc%2Fpath.git'),'')
  assert.equal(validCloneName('..'),false)
  assert.equal(validCloneName('第二份'),true)
})

test('switching projects cannot move a row, even when a previously absent computer returns',()=>{
  const initial=['sky','moon','tide']
  assert.equal(shelfOrder(initial,['tide','sky']),initial)
  const moved=moveProject(initial,'sky','tide',true)
  assert.deepEqual(moved,['moon','tide','sky'])
  assert.deepEqual(shelfOrder(moved,['tide','sky','cloud','moon']),[...moved,'cloud'])
  assert.deepEqual(shelfOrder(initial,['sky','moon','tide','copy'],new Map([['copy','sky']])),['sky','copy','moon','tide'])
  assert.deepEqual(moveProject(initial,'tide','sky',false),['tide','sky','moon'])
  assert.equal(moveProject(initial,'gone','sky',false),initial)
})

test('pins and order from the previous profile survive grouping, reordering and a restart',()=>{
  const old=restoreShelf('', '["tide","sky","sky"]','["sky","moon","tide"]')
  assert.deepEqual(old.order,['tide','sky','moon'])
  assert.deepEqual(old.pinned,['tide','sky'])
  const before={...old,usual:['moon']}
  const after=arrangeProject(before,'sky','moon',true)
  assert.deepEqual(after,{order:['tide','moon','sky'],pinned:['tide'],usual:['moon','sky']})
  assert.deepEqual(restoreShelf(JSON.stringify(after),'["sky"]','[]'),after)
  const hosts=new Map([['moon','a'],['sky','b'],['tide','b']])
  assert.equal(arrangeProject(after,'moon','sky',false,hosts),after)
  const moved=arrangeProject(after,'sky','tide',false,hosts)
  assert.deepEqual(moved.usual,after.usual)
  assert.deepEqual(moved.order,['sky','tide','moon'])
  assert.deepEqual(restoreShelf('{','["sky",false]',']').order,['sky'])
})

test('same-named folders on the same machine show the distinguishing path segment',()=>{
  const rows=['summer','winter'].map(name=>({key:name,title:'信箱',computer:'a',server:'海岛',directory:'/home/'+name+'/信箱'}))
  const hints=remoteFolders([...rows,{key:'b',title:'信箱',computer:'b',server:'海岛',directory:'/home/summer/信箱'}])
  assert.deepEqual([...hints],[['summer','summer'],['winter','winter']])
})

test('reopen the known original after a rename, never the replacement or a runnable page',()=>{
  const file={path:'letter.md',fileId:'original'}
  const folder={path:'studio',fileId:'place'}
  const room={...folder,dir:true}
  const changed={...file,path:'july.md'}
  const replacement={...file,fileId:'second'}
  const reopened=(...entries)=>returnAddress({file,folder},{entries:[room,replacement,...entries]})
  assert.deepEqual(reopened(changed),{folder,file:changed})
  assert.deepEqual(reopened(changed,{...changed,path:'another.md'}),{folder})
  assert.deepEqual(reopened(),{folder})
  assert.deepEqual(reopened({...file,path:'start.html'}),{folder})
  assert.deepEqual(returnAddress({file},{entries:[file],preview:true}),{})
  assert.deepEqual(returnAddress({file:{path:file.path}},{entries:[file]}),{})
})

test('a partial folder listing restores an identified original in its last view, never a guess outside the readable paths',()=>{
  const file={path:'draft/july.md',fileId:'original',manualSource:true}
  const folder={path:'draft',fileId:'shelf'}
  const entries=[file,{...folder,dir:true}]
  const issues=[{path:'backup',reason:'permission'},{path:'bad:name',reason:'name'}]
  assert.deepEqual(returnAddress({file,folder},{entries,issues}),{file,folder})
  const moved={...file,path:'outside.md'}
  assert.deepEqual(returnAddress({file},{entries:[moved],issues}),{})
  assert.deepEqual(returnAddress({file},{entries:[{...file,fileId:'replacement'}],issues}),{})
  assert.deepEqual(returnAddress({file:{...file,manualSource:'yes'}},{entries,issues}),{file:{path:file.path,fileId:file.fileId}})
})

test('确认远程项目后沿用带入时的顺序、分组和封面，已选择过的封面优先',()=>{
  const original={order:['one','old','two'],pinned:['old'],usual:['one','old']}
  const places=[{key:'live',previousKey:'old'}]
  const {layout,origins}=adoptPlaces(original,places)
  assert.deepEqual(layout,{order:['one','live','two'],pinned:['live'],usual:['one','live']})
  assert.equal(adoptPlaces(layout,places).layout,layout)
  assert.equal(adoptPlaces(original,[...places,{key:'old'}]).layout,original)
  const both={...original,order:[...original.order,'live']}
  assert.equal(adoptPlaces(both,places).layout,both)
  const choices=new Map([['old','6'],['two','2'],['one','1']])
  const plan=()=>planCovers(layout.order,id=>choices.get(id)??'',origins)
  assert.equal(plan().byId.get('live'),6)
  assert.deepEqual(plan().fresh,['live'])
  choices.set('live','0')
  assert.equal(plan().byId.get('live'),0)
  assert.deepEqual(plan().fresh,[])
})
