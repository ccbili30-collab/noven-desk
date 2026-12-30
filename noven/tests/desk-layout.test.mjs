import test from 'node:test'
import { webSticker } from '../src/ledger/web-sticker.ts'
import assert from 'node:assert/strict'
import { spatialGrid as grid, placeNewItems } from '../src/ledger/spatial-grid.ts'

const file = (path) => ({ id: 'file-' + path, path, col: 0, row: 0, w: 4, h: 2 })
const box = ({ col, row, w, h }) => [col, row, w, h]
function check(tiles) {
  const used = new Set()
  for (const tile of tiles) {
    assert.ok(tile.col >= 0 && tile.col + tile.w <= grid.columns && tile.h > 0)
    for (let j = 0; j < tile.h; j++)
      for (let i = 0; i < tile.w; i++) {
        const key = [tile.col + i, tile.row + j].join()
        assert.ok(!used.has(key), 'overlap at ' + key)
        used.add(key)
      }
  }
}

test('projects and rooms share one arrangement; the first row is actionable, the theme stays prominent', () => {
  const rows = [
    { id: 'theme', isTheme: true, col: 0, row: 0, w: 6, h: 3, folderPath: 'Story' },
    { id: 'src', col: 0, row: 0, w: 4, h: 2, folderPath: 'src' },
    file('README.md'),
    file('package.json'),
    file('启动.command'),
    file('计划.md'),
    file('tsconfig.json'),
  ]
  placeNewItems(rows, new Set())
  check(rows)
  assert.deepEqual(box(rows[4]), [0, 0, 4, 2])
  assert.deepEqual(box(rows[3]), [4, 0, 4, 2])
  assert.deepEqual(box(rows[2]), [8, 0, 4, 2])
  assert.deepEqual(box(rows[0]), [0, 2, 6, 3])
  const pinned = { ...file('草稿/启动.command'), col: 5, row: 4, w: 3 }
  const room = [pinned, file('草稿/说明.md'), file('草稿/计划.md')]
  placeNewItems(room, new Set([pinned.id]))
  assert.deepEqual(box(pinned), [5, 4, 3, 2])
  assert.ok(room[1].row >= 6)
  const before = grid.remember(room)
  grid.compose(room)
  check(room)
  assert.deepEqual(box(pinned), [0, 0, 4, 2])
  assert.ok(grid.undo(room, grid.changes(room, before)))
  assert.deepEqual(box(pinned), [5, 4, 3, 2])
})

test('a linked launcher gets the same priority, preserving locked artwork and all original identities', () => {
  const link = {
    id: 'door',
    isPortal: true,
    portalTarget: { id: 'file-work/入口.sh' },
    col: 7,
    row: 7,
    w: 3,
    h: 2,
  }
  const art = { id: 'wall', locked: true, col: 5, row: 1, w: 7, h: 5 }
  const tiles = [art, ...Array.from({ length: 34 }, (_, i) => file(i + '.md')), link]
  const ids = tiles.map((t) => t.id)
  grid.compose(tiles)
  assert.deepEqual(box(art), [5, 1, 7, 5])
  assert.equal(link.col, 0)
  assert.equal(link.row, 0)
  check(tiles)
  assert.deepEqual(
    tiles.map((t) => t.id),
    ids,
  )
  const once = tiles.map(box)
  grid.compose(tiles)
  assert.deepEqual(tiles.map(box), once)
})

test('a launch sticker always has an editable original, including Go project declarations', async () => {
  const { classifyWorkspaceFile } = await import('../src/ledger/file-kind.ts')
  for (const file of ['project/go.mod', 'Makefile', '启动.command', 'run.sh', 'Cargo.toml', 'package.json']) {
    assert.equal(classifyWorkspaceFile(file), 'code', file)
  }
})

test('the first row of a large project contains a launcher, its command list and guide', () => {
  const sheets = [
    '启动.command',
    '构建.sh',
    '测试.py',
    'server.js',
    'package.json',
    'README.md',
    'README.zh.md',
    'report.md',
  ].map(file)
  grid.compose(sheets)
  check(sheets)
  assert.deepEqual(
    sheets.filter((item) => item.row === 0).map((item) => item.path),
    ['启动.command', 'package.json', 'README.md'],
  )
  assert.deepEqual(box(sheets[4]), [4, 0, 4, 2])
  assert.deepEqual(box(sheets[5]), [8, 0, 4, 2])
  const slots = sheets.map(box)
  grid.compose(sheets)
  assert.deepEqual(sheets.map(box), slots)
})

test('ordinary artwork retains the size chosen by its author and the locked work stays put', () => {
  const drawings = [
    { ...file('场景.png'), col: 5, row: 5, w: 7, h: 5 },
    { ...file('角色.png'), locked: true, col: 0, row: 2, w: 4, h: 4 },
  ]
  grid.compose(drawings)
  check(drawings)
  assert.deepEqual(box(drawings[0]).slice(-2), [7, 5])
  assert.deepEqual(box(drawings[1]), [0, 2, 4, 4])
})

import { sourceModule } from './source-module.mjs'
for (const card of [
  { id: 'portal-1', isPortal: true, portalTarget: { id: 'file-信.md', fileId: 'anchor' } },
  { id: 'web-2', entityKind: 'web.url', url: 'https://example.org/Coast?A=1' },
]) {
  test(card.id + ' returns to the dropped cell and carries its original art across rooms', async (t) => {
    const { transferSticker } = await sourceModule(t, 'ledger/layout-changes.ts')
    const source = { scope: 'dir:海岛', cap: 'dir-海岛' }
    const goal = { scope: 'dir:灯塔', cap: 'dir-灯塔' }
    const data = {
      'noven.sp3:dir:海岛': { layout: { 'dir-海岛': [{ ...card, col: 0, row: 0, w: 4, h: 2, extra: '原标识' }] } },
      'noven.sp3.media:dir:海岛': { ['cover:' + card.id]: 'art' },
    }
    const point = { col: 8, row: 5 }
    const here = transferSticker(data, source, { ...source, ...point }, card.id)
    const item = here['noven.sp3:dir:海岛'].layout['dir-海岛'][0]
    assert.deepEqual([item.col, item.row], [6, 4])
    assert.equal(data['noven.sp3:dir:海岛'].layout['dir-海岛'][0].row, 0)
    const neighbour = { id: 'file-旧照片', w: 4, h: 2, row: 3, col: 2 }
    const there = transferSticker(here, source, { ...goal, col: 3, row: 4, visible: [neighbour] }, card.id)
    assert.equal(there['noven.sp3:dir:海岛'].layout['dir-海岛'].length, 0)
    const arrived = there['noven.sp3:dir:灯塔'].layout['dir-灯塔']
    assert.deepEqual(
      arrived.find((r) => r.id === card.id),
      { ...item, col: 1, row: 3 },
    )
    assert.ok(arrived.find((r) => r.id === neighbour.id).row >= 5, 'displaced neighbour is preserved')
    assert.equal(neighbour.row, 3, 'projection remains immutable')
    assert.equal(there['noven.sp3.media:dir:灯塔']['cover:' + card.id], 'art')
    assert.deepEqual(there['noven.sp3.media:dir:海岛'], {})
    assert.throws(() => transferSticker(there, goal, { ...goal, row: -1, col: Infinity }, card.id))
  })
}

test('web labels keep the name or a readable location without private address parameters', () => {
  const url = 'https://example.org/notes?part=02#note'
  for (const title of [undefined, url, url.slice(8)]) {
    const web = webSticker('site', url, title)
    assert.equal(web.title, 'example.org/notes')
    assert.equal(web.url, url)
  }
  assert.equal(webSticker('site', url, '潮汐图').title, '潮汐图')
  assert.equal(webSticker('site', 'https://example.org/').title, 'example.org')
})

test('mixed media gets a first arrangement only until the author starts placing items', () => {
  const pictures = Array.from({ length: 8 }, (_, i) => ({ ...file(i + '.png'), fileKind: 'image' }))
  const folders = ['字体','模板','笔刷','草图'].map(folderPath => ({...file(folderPath), folderPath}))
  const items = [pictures[0], ...folders, ...pictures.slice(1), {...file('palette.js'), fileKind: 'code'}]
  placeNewItems(items, new Set())
  check(items)
  assert.ok(folders.every(tile => tile.row === 0 && tile.h === 1))
  assert.ok(pictures.every(tile => tile.row > 0 && tile.row < items.at(-1).row))
  Object.assign(pictures[0], { row: 9, col: 2, w: 7, h: 4 })
  const saved = items.map(box)
  items.push({...file('late.png'), fileKind:'image'})
  placeNewItems(items, new Set(items.slice(0, -1).map(tile => tile.id)))
  assert.deepEqual(items.slice(0,-1).map(box), saved)
  assert.equal(items.at(-1).row, 13)
  check(items)
})
