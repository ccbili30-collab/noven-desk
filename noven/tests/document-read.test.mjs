/** An editor's own save must not be reported as an external change by a concurrent refresh. */
import assert from 'node:assert/strict'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { profile } from './support.mjs'

test('refresh and save see one of the two complete revisions of the same original', async (t) => {
  const data = await profile()
  t.after(() => data.dispose())
  const { request, root } = await data.start()
  const path = '笔记.txt'
  const file = join(root, path)
  let base = '原稿'
  await writeFile(file, base)
  const api = 'noven-doc?' + new URLSearchParams({ root, path })
  const { fileId } = await (await request(api)).json()
  assert.ok(fileId)
  for (let n = 0; n < 16; n++) {
    const content = '修订 ' + n
    const write = request(api, { root, path, base, content, fileId })
    const reading = Array.from({ length: 8 }, async (_, i) => {
      await delay(i)
      const response = await request(api)
      return { status: response.status, doc: await response.json() }
    })
    const reads = await Promise.all(reading)
    const result = await write
    assert.equal(result.status, 200)
    assert.equal((await result.json()).fileId, fileId)
    for (const { status, doc } of reads) {
      assert.equal(status, 200, JSON.stringify(doc))
      assert.equal(doc.fileId, fileId)
      assert.ok(doc.content === base || doc.content === content)
    }
    base = content
  }

  // A different file at the same path with identical bytes cannot use this receipt.
  await rename(file, join(root, '旧稿.txt'))
  await writeFile(file, base)
  assert.notEqual((await (await request(api)).json()).fileId, fileId)
  const refused = await request(api, { root, path, base, content: '旧窗口的内容', fileId })
  assert.equal(refused.status, 409)
  assert.equal(await readFile(file, 'utf8'), base)
})
