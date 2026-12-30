/** A directory keeps one real desk whether standalone, a theme tab, or a theme itself. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { sourceModule } from './source-module.mjs'

async function project(t) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'noven-desks-')))
  const prior = process.env.NOVEN_HOME
  process.env.NOVEN_HOME = home
  t.after(async () => {
    if (prior === undefined) delete process.env.NOVEN_HOME
    else process.env.NOVEN_HOME = prior
    await rm(home, { recursive: true, force: true })
  })
  const root = await mkdtemp(join(home, 'project-'))
  const { workspaceCanvas } = await sourceModule(t, 'ledger/desk-actions.ts')
  const { applyFolderOp } = await sourceModule(t, 'backend/workspace/workspace-actions.ts')
  return {
    root,
    act: (op, path, fields = {}) => applyFolderOp(root, { op, path, ...fields }),
    read: (desk, room, request) => workspaceCanvas(root, { op: 'get_state', room, desk }, request),
    edit: (desk, ops, request) => workspaceCanvas(root, { op: 'arrange', desk, ops }, request),
    layout: () => readFile(join(root, '.noven/spatial-layout.json'), 'utf8'),
  }
}

test('ordinary folders project direct children only and connected tabs resolve to the parent board', async t => {
  const { WorkspaceIndex } = await sourceModule(t, 'ledger/workspace-model.ts')
  const { workspaceBoard } = await sourceModule(t, 'ledger/workspace-board.ts')
  const room = '工程'
  const tab = room + '/assets'
  const dir = tab + '/icons'
  const rows = [
    { path: room, theme: { enabled: true, omittedSpokes: ['src'] } },
    { path: tab }, { path: dir }, { path: room + '/src' }, { path: dir + '/主题', theme: { enabled: true } },
    { path: dir + '/海.png', dir: false }, { path: dir + '/私稿.md', hidden: true, dir: false },
    { path: dir + '/草稿.md', treeOnly: true, dir: false }, { path: dir + '/主题/封面.md', dir: false },
  ].map(row => ({ dir: true, title: row.path.split('/').at(-1), fileId: 'id-' + row.path, ...row }))
  const index = new WorkspaceIndex(rows)
  const view = path => workspaceBoard(index, '/project', '开发', { room: path })
  assert.equal(index.deskOwner(''), '')
  assert.equal(index.deskOwner(room), room)
  assert.equal(index.deskOwner(tab), room)
  assert.equal(index.deskOwner(dir), dir)
  assert.equal(index.deskOwner(room + '/src'), room + '/src')
  assert.equal(view(tab).scopeId, 'dir:' + room)
  assert.equal(view(tab).viewMode, 'theme-room')
  assert.equal(view(tab).activeCap, 'dir-' + tab)
  const board = view(dir)
  assert.equal(board.viewMode, 'folder-desk')
  assert.equal(board.scopeId, 'dir:' + dir)
  assert.deepEqual(board.caps, [{ id: 'dir-' + dir, fileId: 'id-' + dir, folderPath: dir, label: 'icons', icon: 'folder' }])
  assert.deepEqual(board.entitiesByCap[board.activeCap].map(tile => tile.id), ['dir-' + dir + '/主题', 'file-' + dir + '/海.png'])
  assert.equal(index.canTogglePlacement(dir + '/草稿.md'), true)
  assert.equal(index.canTogglePlacement(dir + '/私稿.md'), false)
  assert.deepEqual(view(dir + '/海.png').caps, [])
  const ref = { kind: 'capsule', id: 'dir-' + tab, fileId: 'id-' + tab }
  const link = { id: 'portal-tab', isPortal: true, portalTarget: ref }
  const illustration = { art: 'gallery', caption: '查看素材' }
  const store = {
    ['noven.sp3:dir:' + room]: { layout: { ['dir-' + room]: [link] } },
    'noven.sp3.faces': { [ref.id]: { illustration } },
  }
  const reloaded = workspaceBoard(index, '/project', '开发', { room, store }).entitiesByCap['dir-' + room]
  assert.deepEqual(reloaded.find((tile) => tile.id === link.id).illustration, illustration)
  assert.equal(reloaded.find((tile) => tile.id === ref.id).folderPath, tab)
})

test('stowing, restoring and adding files preserve deep folder positions and authored whitespace', async t => {
  const { root, read, edit, act, layout } = await project(t)
  const dir = '开发/素材/插图'
  const path = dir + '/海.md'
  const id = 'file-' + path
  await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, path), '海风')
  await writeFile(join(root, '外页.md'), '星空')
  assert.deepEqual((await read(dir)).canvas_layout.map(tile => tile.path), [path])
  await assert.rejects(layout(), { code: 'ENOENT' })
  await edit(dir, [
    { kind: 'place', id, col: 6, row: 8, w: 4, h: 3 },
    { kind: 'label', id, title: '海边的风' },
    { kind: 'portal', source: 'file-外页.md', col: 0, row: 1 },
    { kind: 'web', url: 'https://example.org', title: '潮汐', col: 0, row: 5, w: 3, h: 2 },
  ])
  await act('present', path, { view: 'tree' })
  const stowed = await read(dir)
  assert.equal(stowed.canvas_layout.some(tile => tile.id === id), false)
  assert.deepEqual(stowed.files, [{ name: '海.md', path, treeOnly: true }])
  await act('present', path, { view: 'file' })
  await writeFile(join(root, dir, '风.md'), '新稿')
  const saved = await layout()
  const state = await read(dir)
  const item = state.canvas_layout.find(tile => tile.id === id)
  assert.deepEqual([item.title, item.col, item.row, item.w, item.h], ['海边的风', 6, 8, 4, 3])
  assert.ok(state.canvas_layout.find(tile => tile.path === dir + '/风.md').row >= 11)
  assert.ok(state.canvas_layout.some(tile => tile.portalTarget?.id === 'file-外页.md' && !tile.unavailable))
  assert.ok(state.canvas_layout.some(tile => tile.title === '潮汐' && tile.url))
  assert.equal(await readFile(join(root, path), 'utf8'), '海风')
  await assert.rejects(read(path))
  await assert.rejects(read(dir, '开发/素材'))
  await assert.rejects(edit(dir, [{ kind: 'move', id, col: 2 }], { authorized: () => false }))
  assert.equal(await layout(), saved)
})

test('connecting and releasing a folder reuses one desk and rejects stale selections', async t => {
  const { root, read, edit, act, layout } = await project(t)
  const parent = '工程/开发'
  const dir = parent + '/素材'
  const id = 'file-' + dir + '/星.md'
  await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, dir, '星.md'), '星')
  const place = row => edit(dir, [{ kind: 'place', id, col: 3, row, w: 6, h: 2 }])
  await place(5)
  const { fileId } = (await read(dir)).caps[0]
  const refs = [{ root, kind: 'selection', label: '素材', room: dir, roomId: fileId, desk: dir, deskId: fileId }]
  assert.equal((await read(undefined, undefined, { refs })).desk, dir)
  const check = async (owner, row) => {
    const before = await layout()
    const state = await read(dir)
    assert.equal(state.room, owner)
    assert.equal(state.canvas_layout.find(tile => tile.id === id).row, row)
    assert.equal(await layout(), before, 'viewing never migrates a layout on disk')
  }
  await act('promote_theme', parent)
  await check(parent, 5)
  await assert.rejects(read(undefined, undefined, { refs }))
  await place(7)
  await act('set_spoke', dir, { connected: false })
  await check(dir, 7)
  await place(8)
  await act('set_spoke', dir, { connected: true })
  await check(parent, 8)
  await act('promote_theme', dir)
  await check(dir, 8)
  await place(9)
  await act('demote_theme', dir)
  await check(parent, 9)
  await place(10)
  await act('demote_theme', parent)
  await check(dir, 10)
  await place(11)
  const owners = Object.entries(JSON.parse(await layout())).filter(([, board]) => board.layout?.['dir-' + dir])
  assert.deepEqual(owners.map(([key]) => key), ['noven.sp3:dir:' + dir])
  await act('present', dir, { view: 'hidden' })
  await assert.rejects(read(dir))
  await assert.rejects(read(undefined, undefined, { refs }))
})

test('explicit moves and external directory moves carry the sticker layout across ordinary folders and tabs', async t => {
  const { root, read, edit, act } = await project(t)
  const dir = '工程/素材'
  await mkdir(join(root, dir), { recursive: true })
  await mkdir(join(root, '图书/插画'), { recursive: true })
  await act('promote_theme', '工程')
  await writeFile(join(root, dir, '海.md'), '原文')
  await edit(dir, [{ kind: 'place', id: 'file-' + dir + '/海.md', col: 1, row: 8, w: 5, h: 3 }])
  const check = async folder => {
    const items = (await read(folder)).canvas_layout.filter(tile => tile.path === folder + '/海.md')
    assert.equal(items.length, 1)
    assert.deepEqual([items[0].col, items[0].row, items[0].w, items[0].h], [1, 8, 5, 3])
  }
  await act('move_into_folder', dir, { from: dir, toDir: '图书' })
  await check('图书/素材')
  await act('move_into_folder', '图书/素材/海.md', { from: '图书/素材/海.md', toDir: '图书/插画' })
  await check('图书/插画')
  await rename(join(root, '图书/插画'), join(root, '工程/插画'))
  await check('工程/插画')
})

test('an old placement left on the hall follows the verified original into its ordinary folder once', async t => {
  const { root, read, edit, layout, act } = await project(t)
  const dir = '素材/插画'
  const path = dir + '/画.md'
  const id = 'file-' + path
  const cap = 'dir-' + dir
  const board = 'noven.sp3:dir:' + dir
  await mkdir(join(root, dir), { recursive: true })
  await writeFile(join(root, path), '原图')
  await edit(dir, [{ kind: 'place', id, row: 7, col: 3, w: 6, h: 3 }])
  // Older clients followed the file's name but kept its dormant row on the hall.
  const legacy = JSON.parse(await layout())
  legacy['noven.sp3:ws:' + root] = { layout: { 'workspace-board': legacy[board].layout[cap] } }
  delete legacy[board]
  const stored = JSON.stringify(legacy)
  await writeFile(join(root, '.noven/spatial-layout.json'), stored)
  await rename(join(root, path), join(root, '原图.md'))
  await writeFile(join(root, path), '替身')
  const [other] = (await read(dir)).canvas_layout
  assert.deepEqual([other.row, other.col], [0, 0], 'a replacement cannot inherit the original placement')
  await rename(join(root, path), join(root, '替身.md'))
  await rename(join(root, '原图.md'), join(root, path))
  const [item] = (await read(dir)).canvas_layout
  assert.deepEqual([item.row, item.col, item.w, item.h], [7, 3, 6, 3])
  assert.equal(await layout(), stored)
  await edit(dir, [{ kind: 'move', id, row: 9 }])
  const saved = JSON.parse(await layout())
  assert.deepEqual(saved['noven.sp3:ws:' + root].layout['workspace-board'], [])
  assert.equal(saved[board].layout[cap].length, 1)
  await mkdir(join(root, '空白'))
  await act('move_into_folder', path, { from: path, toDir: '空白' })
  assert.equal((await read('空白')).canvas_layout.find(row => row.path === '空白/画.md').row, 9)
})

test('dragging one neighbour fixes a newly arrived sticker where it landed, through reload and undo', async t => {
  const { root, read, act, edit, layout } = await project(t)
  const { spatialGrid } = await sourceModule(t, 'ledger/spatial-grid.ts')
  const dir = '插画'
  const a = 'file-插画/甲.md'
  const b = 'file-插画/乙.md'
  await mkdir(join(root, dir))
  await writeFile(join(root, dir, '甲.md'), '甲')
  await writeFile(join(root, '乙.md'), '乙')
  await edit(dir, [{ kind: 'place', id: a, col: 0, row: 3, w: 4, h: 2 }])
  await edit('', [{ kind: 'place', id: 'file-乙.md', col: 4, row: 1, w: 4, h: 2 }])
  await act('move_into_folder', '乙.md', { from: '乙.md', toDir: dir })
  const readItems = async () => (await read(dir)).canvas_layout
  const rows = items => [a, b].map(id => items.find(tile => tile.id === id).row)
  const initial = await layout()
  const shown = await readItems()
  assert.deepEqual(rows(shown), [3, 5])
  assert.equal(await layout(), initial, 'display alone must not fix the provisional position')
  const start = spatialGrid.remember(shown)
  shown.find(tile => tile.id === a).row = 8
  spatialGrid.settle(shown, a)
  assert.deepEqual(rows(shown), [8, 5])
  const moves = spatialGrid.changes(shown, start)
  assert.equal(moves.size, 1)
  await edit(dir, [{ kind: 'move', id: a, row: 8 }])
  const reopened = await readItems()
  assert.deepEqual(rows(reopened), [8, 5])
  const saved = JSON.parse(await layout())['noven.sp3:dir:插画'].layout['dir-插画'].find(tile => tile.id === b)
  assert.deepEqual([saved.col, saved.row], [0, 5])
  assert.ok(spatialGrid.undo(reopened, moves))
  assert.deepEqual(rows(reopened), [3, 5])
  await edit(dir, [{ kind: 'move', id: a, row: reopened.find(tile => tile.id === a).row }])
  assert.deepEqual(rows(await readItems()), [3, 5])
})

test('two windows can independently move a neighbour and a sticker with only one saved coordinate', async t => {
  const { applyBoardEdit, mergeLayouts } = await sourceModule(t, 'ledger/layout-changes.ts')
  const scope = 'noven.sp3:dir:插画'
  const cap = 'dir-插画'
  const a = { id: 'file-插画/甲.md', col: 0, row: 3 }
  const b = { id: 'file-插画/乙.md', col: 7, extension: 'keep' }
  const other = { id: 'file-插画/收起.md', w: 3 }
  const view = (...tiles) => ({ layout: { [cap]: tiles } })
  const base = { [scope]: view(a, b, other) }
  const shown = { ...b, col: 0, row: 5 }
  const change = (left, right, positions = {}) => ({
    [scope]: applyBoardEdit(base[scope], view(a, shown), view(left, right), { scope, positions }),
  })
  const first = {}
  const local = change({ ...a, row: 8 }, shown, first)
  assert.deepEqual(local[scope].layout[cap], [{ ...a, row: 8 }, shown, other])
  const remote = change(a, { ...shown, row: 1 })
  const merged = mergeLayouts(base, local, remote, first)
  assert.deepEqual(merged[scope].layout[cap], [{ ...a, row: 8 }, { ...shown, row: 1 }, other])
  const conflict = change(a, { ...shown, row: 2 })
  assert.throws(() => mergeLayouts(base, conflict, remote, first), /Conflicting layout edits/)
})

test('an explicit webpage or link drop fixes an untouched folder without changing either neighbour', async t => {
  const { WorkspaceIndex } = await sourceModule(t, 'ledger/workspace-model.ts')
  const { workspaceBoard, transferSticker } = await sourceModule(t, 'ledger/workspace-board.ts')
  const root = '/project', dir = '素材', cap = 'dir-' + dir, scope = 'dir:' + dir
  const entries = [dir, dir + '/甲.md', dir + '/乙.md', '信.md'].map(path => ({
    path, dir: path === dir, title: path.split('/').at(-1), fileId: 'entry-' + path,
  }))
  const index = new WorkspaceIndex(entries)
  const project = 'noven.sp3:ws:' + root
  const view = store => workspaceBoard(index, root, '项目', { room: dir, store }).entitiesByCap[cap]
  for (const fields of [
    { id: 'web-1', entityKind: 'web.url', url: 'https://example.org', title: '潮汐' },
    { id: 'portal-1', isPortal: true, portalTarget: { kind: 'sticker', id: 'file-信.md', fileId: 'entry-信.md' } },
  ]) {
    const sticker = { ...fields, col: 0, row: 1, w: 4, h: 2, extension: { original: '保留' } }
    const store = { [project]: { layout: { 'workspace-board': [sticker] } } }
    const visible = view(store)
    const next = transferSticker(store, { scope: 'ws:' + root, cap: 'workspace-board' },
      { scope, cap, col: 6, row: 9, visible }, sticker.id)
    assert.deepEqual(next[project].layout['workspace-board'], [])
    assert.deepEqual(next['noven.sp3:' + scope].layout[cap].find(row => row.id === sticker.id),
      { ...sticker, col: 4, row: 8 })
    const reopened = view(JSON.parse(JSON.stringify(next)))
    assert.deepEqual(reopened.map(row => row.row), [0, 0, 8])
    assert.deepEqual(reopened.slice(0, 2).map(row => row.col), visible.map(row => row.col))
    assert.ok(!reopened.at(-1).unavailable)
  }
})

test('moving a wide physical original preserves the unsaved first arrangement of other visible originals only', async t => {
  const { root, read, edit, act } = await project(t)
  const dir = '工作/素材', empty = '工作/空白'
  await mkdir(join(root, dir), { recursive: true })
  await mkdir(join(root, empty))
  for (const name of ['甲.md', '乙.md']) await writeFile(join(root, dir, name), name)
  for (const [name, view] of [['收起.md', 'tree'], ['隐藏.md', 'hidden']]) {
    await writeFile(join(root, empty, name), name)
    await act('present', empty + '/' + name, { view })
  }
  await writeFile(join(root, '0.md'), '移入')
  await edit('', [{ kind: 'place', id: 'file-0.md', col: 1, row: 8, w: 10, h: 2 }])
  const boxes = async folder => (await read(folder)).canvas_layout
    .map(({ path, col, row, w, h }) => [path, col, row, w, h])
  const before = await boxes(dir)
  await act('move_into_folder', '0.md', { from: '0.md', toDir: empty })
  assert.deepEqual(await boxes(empty), [[empty + '/0.md', 1, 8, 10, 2]])
  await act('move_into_folder', empty + '/0.md', { from: empty + '/0.md', toDir: dir })
  const after = await boxes(dir)
  assert.deepEqual(after.filter(([path]) => path !== dir + '/0.md'), before)
  assert.deepEqual(after.find(([path]) => path === dir + '/0.md'), [dir + '/0.md', 0, 2, 10, 2])
})

test('undo restores automatic centering without moving pinned neighbors or changing a later placement', async t => {
  const { applyBoardEdit } = await sourceModule(t, 'ledger/layout-changes.ts')
  const { spatialGrid } = await sourceModule(t, 'ledger/spatial-grid.ts')
  const a = { id: 'a', col: 0, row: 0, w: 4, h: 2 }
  const b = { ...a, id: 'b', col: 4 }
  const view = (row) => ({ layout: { desk: [a, { ...b, row }] } })
  const auto = spatialGrid.remember([a, b])
  assert.equal(spatialGrid.matches([b, a], auto), true)
  assert.equal(spatialGrid.matches([a], auto), false)
  assert.equal(spatialGrid.matches([a, { ...b, col: 8 }], auto), false)
  assert.equal(spatialGrid.matches([a, { ...b, id: 'new' }], auto), false)
  const manual = applyBoardEdit({}, view(0), view(4))
  assert.equal(manual.centerContent, undefined)
  const restored = applyBoardEdit(manual, view(4), { ...view(0), centerContent: true })
  assert.deepEqual(restored, { ...view(0), centerContent: true })
  const next = applyBoardEdit(restored, view(0), view(2))
  assert.deepEqual(next, view(2))
})
