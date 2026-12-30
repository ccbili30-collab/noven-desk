import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

test('a change cannot be applied to a newer text, a replacement file, a link or a replacement directory', async t => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), 'noven-inspect-')))
  const home=process.env.NOVEN_HOME
  process.env.NOVEN_HOME=join(scratch,'ledger')
  t.after(async()=>{
    if(home===undefined)delete process.env.NOVEN_HOME
    else process.env.NOVEN_HOME=home
    await rm(scratch,{recursive:true,force:true})
  })
  const source=resolve(import.meta.dirname,'..')
  const entry=join(scratch,'review.mjs')
  await build({
    absWorkingDir:source,tsconfig:'tsconfig.json',bundle:true,platform:'node',format:'esm',outfile:entry,
    stdin:{resolveDir:source,contents:[
      "export { saveDocumentText } from './src/ledger/document-identity.ts'",
      "export { projectTrash } from './src/ledger/project-trash.ts'",
      "export { inspectStudioAddress as inspect } from './src/backend/studio-address.ts'",
      "export { registerProject,registryRow } from './src/ledger/registry.ts'",
    ].join('\n')},
  })
  const {registerProject,registryRow,inspect,projectTrash,saveDocumentText}=await import(pathToFileURL(entry))
  const root=join(scratch,'小岛')
  const file=join(root,'第一章.md')
  await mkdir(root)
  await writeFile(file,'一盏灯')
  await registerProject(root)
  const {directoryId}=await registryRow(root)
  const project={root,directoryId}
  const address={path:'第一章.md',id:'edit'}
  const pick={path:address.path,witnessedAt:Date.now()}
  assert.equal((await inspect({...project,pick})).kind,'folder')
  assert.equal(await inspect({...project,pick:{...pick,witnessedAt:1}}),null)
  assert.equal(await inspect({...project,pick,locate:true}),null)
  const inspectChange=(witnessedAt,path=address.path)=>inspect({...project,changes:[{...address,witnessedAt,path}]})
  const selected = (await inspectChange(Date.now())).originals[0].file
  const choose = () => ({path:address.path, folder:false,fileId:selected.fileId,witnessedAt:Date.now()})
  const original = choose()
  assert.equal((await inspect({...project,ref:original})).kind,'folder')
  await new Promise(done=>setTimeout(done,10))
  await writeFile(file,'原地改写')
  assert.equal(await inspect({...project,pick}),null,'picker changes during image upload must refuse delivery')
  assert.deepEqual((await inspect({...project,pick,locate:true}))?.recovery,{kind:'edited'})
  assert.equal(await inspect({...project,pick,ref:original,locate:true}),null,'a picker cannot pose as a known original')
  assert.equal(await inspect({...project,ref:original}),null,'in-place edit during upload')
  assert.deepEqual((await inspect({...project,ref:original,locate:true})).recovery,{kind:'edited'})
  const current = choose()
  assert.equal((await inspect({...project,ref:current})).kind,'folder')
  await new Promise(done=>setTimeout(done,10))
  await saveDocumentText(root,file,'原地改写','一盏灯',current.fileId)
  assert.equal(await inspect({...project,ref:current}),null,'normal editor save during upload')
  assert.deepEqual((await inspect({...project,ref:current,locate:true})).recovery,{kind:'edited'})
  const result=await inspectChange(Date.now())
  assert.equal(result.originals[0].file.fileId,current.fileId)
  const receipt=result.originals[0].file
  const ref={path:address.path,folder:false,fileId:receipt.fileId,revision:receipt.revision}
  const check=()=>inspect({...project,ref})
  assert.equal((await check()).kind,'folder')
  const locate=async()=> (await inspect({...project,ref,locate:true})).recovery
  const {added}=await projectTrash(root,{op:'trash',paths:[address.path],fileIds:[receipt.fileId]})
  assert.deepEqual(await locate(),{kind:'trash'})
  assert.equal(await check(),null)
  await projectTrash(root,{op:'restore',id:added[0].id})
  assert.equal(await readFile(file,'utf8'),'一盏灯')
  assert.deepEqual((await inspectChange(1)).originals,[])
  await writeFile(file,'换了一盏灯')
  assert.equal(await check(),null)
  assert.deepEqual(await locate(),{kind:'edited'})
  await rename(file,join(root,'旧稿.md'))
  assert.deepEqual(await locate(),{kind:'moved',path:'旧稿.md'})
  await writeFile(file,'一盏灯')
  assert.deepEqual(await locate(),{kind:'moved',path:'旧稿.md'})
  await assert.rejects(check(), {code:'EEXIST'})
  await rename(join(root,'旧稿.md'),join(scratch,'外部原件.md'))
  assert.deepEqual(await locate(),{kind:'replaced'})
  await rename(file,join(scratch,'移出.md'))
  assert.deepEqual(await locate(),{kind:'missing'})
  const other=join(scratch,'外部.md')
  await writeFile(other,'外部')
  await symlink(other,join(root,'借用.md'))
  assert.deepEqual((await inspectChange(Date.now(),'借用.md')).originals,[])
  assert.deepEqual((await inspectChange(Date.now(),'../外部.md')).originals,[])
  await rename(root,root+'旧')
  await mkdir(root)
  await writeFile(file,'新作品')
  await assert.rejects(registerProject(root,{expectedDirectory:directoryId}))
  assert.equal(await inspect(project),null)
  assert.equal(await check(),null)
  assert.equal(await readFile(file,'utf8'),'新作品')
})
