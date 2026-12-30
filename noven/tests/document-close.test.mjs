/** Cover the desktop receipt at the storage boundary without timing a real quit. */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

test('the final local edit, including an unmounted failed draft, owns its own close receipt', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'noven-draft-'))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  const entry = join(scratch, 'document.mjs')
  await build({
    absWorkingDir: resolve(import.meta.dirname, '..'), tsconfig: 'tsconfig.json',
    stdin: {
      resolveDir:resolve(import.meta.dirname,'../src/frontend/canvas'),
      contents:`export { documentDraft, fileDraftKey, prepareLocalClose } from './document-draft.ts'
        export { projectDrafts } from './document-shelf.ts'`
    }, outfile: entry,
    platform: 'node', bundle: true, format: 'esm',
  })
  const copies = new Map()
  const storage = {
    getItem: key => copies.get(key) ?? null,
    setItem: (key,value) => copies.set(key,value),
    removeItem: key => copies.delete(key),
    get length() { return copies.size },
    key: index => [...copies.keys()][index] ?? null,
  }
  for (const [key, value] of Object.entries({window:new EventTarget(), localStorage:storage, indexedDB:undefined})) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable:true })
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key])
  }
  const { documentDraft, fileDraftKey, projectDrafts, prepareLocalClose } = await import(pathToFileURL(entry))
  const open = async key => {
    const document = documentDraft(key)
    const ready = Promise.withResolvers()
    const leave = document.subscribe(() => { if(document.get().ready) ready.resolve() })
    await ready.promise
    return { document, leave }
  }

  const first = await open('第一份')
  first.document.stage('关窗前最后一句','原稿')
  assert.equal(await prepareLocalClose(),true)
  assert.ok([...copies.values()].some(text=>text.includes('关窗前最后一句')))
  first.document.stage('太大'.repeat(120000))
  first.leave()
  assert.equal(await prepareLocalClose(),false)
  const second = await open('第二份')
  second.document.stage('另一项目','第二份原稿')
  assert.equal(await prepareLocalClose(),false)
  first.document.discard()
  const closing = prepareLocalClose()
  second.document.stage('关窗时又写了一笔')
  assert.equal(await closing,false)
  assert.equal(await prepareLocalClose(),true)
  assert.ok([...copies.values()].some(text=>text.includes('关窗时又写了一笔')))
  const write=storage.setItem
  storage.setItem=()=>{throw new DOMException('no room','QuotaExceededError')}
  second.document.stage('重试时保留最后一行')
  second.leave()
  assert.equal(await prepareLocalClose(),false)
  assert.ok([...copies.values()].some(text=>text.includes('关窗时又写了一笔')))
  storage.setItem=write
  assert.equal(await prepareLocalClose(),true)
  assert.ok([...copies.values()].some(text=>text.includes('重试时保留最后一行')))
  assert.equal(second.document.get().windowOnly,undefined)

  // Two different physical documents can both have been called the same thing.
  const oldFile = await open(fileDraftKey('file-1'))
  oldFile.document.locate('project-a','七月/信.md')
  oldFile.document.stage('写给去年','底稿')
  oldFile.leave()
  const otherFile = await open(fileDraftKey('file-2'))
  otherFile.document.locate('project-b','七月/信.md')
  otherFile.document.stage('写给今年','底稿')
  otherFile.leave()
  assert.equal(await prepareLocalClose(),true)
  assert.deepEqual((await projectDrafts('project-a')).map(({fileId,path})=>[fileId,path]),[['file-1','七月/信.md']])
  assert.deepEqual((await projectDrafts('project-b')).map(x=>x.fileId),['file-2'])
  assert.deepEqual(await projectDrafts('project-c'),[])
  oldFile.document.discard()
  assert.deepEqual(await projectDrafts('project-a'),[])
  assert.equal(otherFile.document.get().draft.text,'写给今年')
  const volatile = await open(fileDraftKey('file-3'))
  volatile.document.locate('project-a','八月/新信.md')
  storage.setItem=()=>{throw new DOMException('no room','QuotaExceededError')}
  volatile.document.stage('没有可用空间','底稿')
  volatile.leave()
  assert.equal(await prepareLocalClose(),false)
  assert.deepEqual((await projectDrafts('project-a')).map(x=>x.fileId),['file-3'])
  assert.deepEqual((await projectDrafts('project-b')).map(x=>x.fileId),['file-2'])
  storage.setItem=write
  assert.equal(await prepareLocalClose(),true)
  assert.deepEqual((await projectDrafts('project-a')).map(x=>x.fileId),['file-3'])
})
