/** Revoke a live workspace grant after staging, without relying on timing or touching a user's project. */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

test('stopping after staging prevents publication of a new document, a room or a layout', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'noven-stop-'))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  const root = await mkdtemp(join(scratch, 'project-'))
  const source = resolve(import.meta.dirname, '..')
  const entry = join(scratch, 'workspace.mjs')
  await build({
    absWorkingDir: source, tsconfig: 'tsconfig.json', bundle: true, platform: 'node', format: 'esm', outfile: entry,
    stdin: { resolveDir: source, contents: [
      "export { applyFolderOp } from './src/backend/workspace/workspace-actions.ts'",
      "export { workspaceCanvas } from './src/ledger/desk-actions.ts'",
    ].join('\n') },
  })
  const { applyFolderOp, workspaceCanvas } = await import(pathToFileURL(entry))
  await writeFile(join(root, '原稿.md'), '保留原文')
  for (const op of ['create_document', 'create_theme', 'arrange']) {
    let revoked = false
    const request = { authorized: async () => {
      const files = await readdir(root, { recursive: true })
      if (files.some(name => name.endsWith('.tmp'))) revoked = true
      return !revoked
    } }
    const change = op === 'arrange'
      ? workspaceCanvas(root, { op, room: '', ops: [{ kind: 'place', id: 'file-原稿.md', col: 0, row: 0, w: 7, h: 5 }] }, request)
      : applyFolderOp(root, op === 'create_theme' ? { op, name: '归途', spokes: ['手记'] }
        : { op, path: '原稿.md', kind: 'text', content: '同名新稿' }, request)
    await assert.rejects(change, /grant expired/, op)
    assert.equal(revoked, true, op)
    assert.equal(await readFile(join(root, '原稿.md'), 'utf8'), '保留原文')
    const entries = await readdir(root, { recursive: true })
    assert.deepEqual(entries.filter(name => name !== '.noven'), ['原稿.md'])
  }
  // Withdrawing approval while a copy is staged must not publish the staged work.
  await assert.rejects(applyFolderOp(root, { op: 'duplicate', path: '原稿.md' }, {
    authorized: async () => !(await readdir(root)).some(name => name.startsWith('.noven-copy-')),
  }), /grant expired/)
  assert.deepEqual((await readdir(root)).filter(name => name !== '.noven'), ['原稿.md'])
})
