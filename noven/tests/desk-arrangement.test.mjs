import test from 'node:test'
import assert from 'node:assert/strict'
import { sourceModule } from './source-module.mjs'
import { exposedPaper, paperViewport } from '../src/frontend/canvas/desk-scroll.ts'
test('only the visible part of a sticker outside a floating composer gets a gesture', () => {
  const field = { left: 410, top: 450, width: 490, height: 250 }
  const viewport = { left: 180, top: 0, width: 750, height: 700 }
  const paper = { left: 440, top: 440, width: 300, height: 210 }
  assert.equal(exposedPaper(paper, viewport, field), true)
  assert.equal(exposedPaper({ ...paper, top: 450 }, viewport, field), false)
  assert.equal(exposedPaper({ ...paper, top: 700 }, viewport), false)
  assert.equal(exposedPaper({ ...paper, top: -209 }, viewport), true)
  assert.equal(exposedPaper({ ...paper, left: 940 }, viewport), false)
})
test('a chat covering the entire window does not expose a rounded sliver as the sidebar expands', () => {
  const chat = { left: 0, top: 0, width: 1440, height: 900 }
  const board = { ...chat, width: 1180 }
  const frame = { ...chat, left: 260.25, width: 1179.75 }
  const last = { left: 834, top: 238, width: 369, height: 179 }
  const inside = paperViewport(board, frame, chat.width, chat.height)
  assert.equal(inside.right, 1179.75)
  const cover = { ...chat, left: -frame.left }
  assert.equal(exposedPaper(inside, inside, cover), false)
  assert.equal(exposedPaper(last, inside, cover), false)
  assert.equal(exposedPaper(last, inside, { ...cover, width: 1439 }), true)
  assert.equal(paperViewport(board, { ...frame, left: 1440 }, chat.width, chat.height), undefined)
})
const make = (name, col) => ({
  id: 'file-' + name + '.md',
  path: name + '.md',
  fileId: 'i-' + name,
  title: name,
  col,
  row: 0,
  w: 4,
  h: 3,
})
const items = [make('风', 0), make('港', 4), make('灯', 8)]
const scopeId = 'ws:/tmp/试验'
const key = 'noven.sp3:' + scopeId
const entries = items.map((x) => ({ ...x, dir: false, hidden: false }))

test('the first board paint after a project switch restores access before the next keyboard event', async t => {
  const { createDeskSources } = await sourceModule(t, 'frontend/canvas/desk-context.ts')
  const desks = createDeskSources()
  const board = new EventTarget()
  const frame = { root: '/海岛' }
  let painted = false
  const received = []
  const off = desks.subscribe(() => received.push(desks.current('sea', frame.root)))
  const close = desks.observe('sea', () => painted ? frame : undefined, board)
  await Promise.resolve()
  painted = true
  board.dispatchEvent(new Event('noven-board-changed'))
  board.dispatchEvent(new Event('noven-board-changed'))
  await Promise.resolve()
  assert.deepEqual(received, [undefined, frame])
  close()
  await Promise.resolve()
  board.dispatchEvent(new Event('noven-board-changed'))
  await Promise.resolve()
  assert.deepEqual(received, [undefined, frame, undefined])
  off()
})

test('placement binds only the one sticker that still represents the open original', async (t) => {
  const { selectedForPlacement } = await sourceModule(t, 'frontend/canvas/desk-context.ts')
  const [old, current] = items
  const index = { byPath: new Map(entries.map((e) => [e.path, e])) }
  const frame = { index, tiles: items, sticker: old }
  const focus = { kind: 'doc', path: current.path, fileId: current.fileId, title: '别名' }
  const portal = { id: 'portal-1', portalTarget: current }
  assert.equal(selectedForPlacement(frame), old)
  assert.equal(selectedForPlacement({ ...frame, focus }), current)
  assert.equal(selectedForPlacement({ ...frame, focus, tiles: [portal] }), portal)
  assert.equal(selectedForPlacement({ ...frame, focus, tiles: [current, portal] }), undefined)
  assert.equal(selectedForPlacement({ ...frame, focus, tiles: [old] }), undefined)
  for (const invalid of [
    { ...focus, fileId: 'replaced' },
    { ...focus, unavailable: true },
    { ...focus, fileId: undefined },
    { kind: 'presented', path: current.path, view: {} },
    { kind: 'presented', path: current.path, view: { sourceId: 'stale' } },
  ]) {
    assert.equal(selectedForPlacement({ ...frame, focus: invalid }), undefined)
  }
  const shown = { kind: 'presented', path: current.path, view: { sourceId: current.fileId } }
  assert.equal(selectedForPlacement({ ...frame, focus: shown }), current)
  index.byPath.set(current.path, { ...current, fileId: 'new-occupant' })
  assert.equal(selectedForPlacement({ ...frame, focus }), undefined)
})

async function setup(t) {
  const { WorkspaceIndex } = await sourceModule(t, 'ledger/workspace-model.ts')
  const { arrange, undoGuard, undoArrangement } = await sourceModule(t, 'ledger/desk-arrangement.ts')
  const { stickerFace, mergeLayouts, setStickerFace } = await sourceModule(t, 'ledger/workspace-board.ts')
  const index = new WorkspaceIndex(entries)
  const run = (ops, store = {}, steps = [], rows = items) => {
    const board = { scopeId, entitiesByCap: { A: rows } }
    const edits = arrange(index, store, board, 'A', { ops }, key, (s) => steps.push(s))
    return { store, steps, edits }
  }
  return { run, stickerFace, mergeLayouts, undoGuard, undoArrangement, setStickerFace }
}
test('a live batch previews the actual collisions, labels and sizes without touching the working projection', async (t) => {
  const { run, stickerFace, mergeLayouts } = await setup(t)
  const { steps, store } = run([
    { kind: 'move', id: items[0].id, col: 4 },
    { kind: 'resize', id: items[0].id, w: 5, h: 4 },
    { kind: 'label', id: items[0].id, title: '海风' },
  ])
  assert.equal(steps[0].tiles[1].row, 3)
  assert.equal(steps[1].tiles[1].row, 4)
  assert.equal(steps[2].title, '海风')
  assert.equal(store[key].layout.A[1].row, 4)
  assert.equal(stickerFace(store, items[0].id).label, '海风')
  assert.equal(items[1].row, 0)
  assert.deepEqual(mergeLayouts(store, {}, { ...store, extra: true }), { extra: true })
})
test('undo protects seats now occupied by the author, displaced neighbours and changed shortcuts', async (t) => {
  const { run, undoGuard } = await setup(t)
  const { steps } = run([{ kind: 'move', id: items[0].id, col: 4 }])
  const after = steps[0].tiles
  const canReturn = undoGuard(items, after)
  assert.equal(canReturn(after), true)
  assert.equal(canReturn([...after, make('月', 0)]), false)
  assert.equal(canReturn([after[0], { ...after[1], row: 9 }, after[2]]), false)
  assert.equal(canReturn([{ ...after[0], fileId: 'else' }, ...after.slice(1)]), false)
  const linked = run([{ kind: 'portal', source: items[0].id, col: 2, row: 6 }]).steps[0].tiles
  assert.equal(undoGuard(items, linked)(linked), true)
  assert.equal(undoGuard(items, linked)([...items, { ...linked[3], row: 9 }]), false)
  assert.equal(after[0].col, 4)
})
test('selection captured at the beginning of a turn cannot migrate to another room, replacement or shortcut', async () => {
  const { deskIntent } = await import('../src/frontend/canvas/desk-intent.ts')
  const stamp = (selected, identity = 'here') => deskIntent({ identity, frame: { sticker: selected } })
  assert.equal(deskIntent(undefined), undefined)
  assert.notEqual(stamp(), stamp(items[0]))
  assert.notEqual(stamp(), stamp(undefined, 'elsewhere'))
  const expected = stamp(items[0])
  assert.equal(expected, stamp({ ...items[0] }))
  assert.notEqual(expected, stamp(items[1]))
  assert.notEqual(expected, stamp({ ...items[0], fileId: 'other' }))
  assert.notEqual(expected, stamp({ ...items[0], portalTarget: items[1] }))
})
test('an acknowledged draft keeps its own selection through queue reorder, withdrawal and retries', async () => {
  const { pendingIntents } = await import('../src/frontend/canvas/desk-intent.ts')
  const pending = pendingIntents()
  pending.note('book','first','one')
  pending.note('book','removed','withdrawn')
  pending.note('book','second','two')
  assert.equal(pending.take('book',undefined), undefined)
  assert.equal(pending.take('book','combined'), undefined)
  assert.equal(pending.take('book','second'), 'two')
  assert.equal(pending.take('book','second'), undefined)
  assert.equal(pending.take('book','first'), 'one')
  pending.clear()
  assert.equal(pending.take('book','removed'), undefined)
  pending.note('book','shared','p1')
  pending.note('other','shared','p2')
  pending.note('book','shared','p3')
  assert.equal(pending.take('foreign','shared'),undefined)
  assert.equal(pending.take('other','shared'),'p2')
  assert.equal(pending.take('book','shared'),'p1')
  pending.note('book','gone','page')
  for (let id=0; id<128; id++) pending.note('book',String(id),id)
  assert.equal(pending.take('book','gone'),undefined)
  assert.equal(pending.take('book','0'),0)
})
test('undo of the first display name preserves another sticker and independent cover edits', async (t) => {
  const { run, stickerFace, setStickerFace, undoArrangement } = await setup(t)
  const { store } = run([{ kind: 'label', id: items[0].id, title: '晚风' }])
  const revert = undoArrangement({}, store, key)
  assert.deepEqual(revert(store), {})
  const moved = { layout: { page: [{ ...items[0], row: 2 }] } }
  assert.deepEqual(revert({ ...store, [key]: moved }), { [key]: moved })
  const also = setStickerFace(store, items[1], 'label', '海港')
  const withCover = setStickerFace(also, items[0], 'cover', 'image')
  assert.equal(stickerFace(revert(also), items[1].id).label, '海港')
  const out = revert(withCover)
  assert.deepEqual(stickerFace(out, items[0].id), { cover: 'image' })
  assert.equal(stickerFace(out, items[1].id).label, '海港')
  assert.throws(() => revert(setStickerFace(store, items[0], 'label', '春风')))
})
test('an illustrated link shares its purpose with the original without changing layout, labels or art underneath', async (t) => {
  const { run, stickerFace, setStickerFace, undoArrangement } = await setup(t)
  const target = items[0]
  const link = { ...target, id: 'portal-1', isPortal: true, locked: true,
    portalTarget: { id: target.id, fileId: target.fileId, kind: 'sticker' } }
  const original = setStickerFace(setStickerFace({}, target, 'label', '来信'), target, 'cover', 'image')
  const face = { kind: 'face', id: link.id, art: 'chat', caption: '接收读者的回信' }
  const { store, steps } = run([face], { ...original }, [], [link])
  const shown = { art: 'chat', caption: face.caption }
  assert.deepEqual(stickerFace(store, target.id), { label: '来信', cover: 'image', illustration: shown })
  assert.deepEqual(stickerFace(store, link.id), {})
  assert.equal(store[key], undefined)
  assert.deepEqual(steps[0].tiles[0], { ...link, illustration: shown })
  assert.deepEqual(undoArrangement(original, store, key)(store), original)
  const reset = run([{ kind: 'face', id: link.id, art: 'reset' }], { ...store }, [], [link])
  assert.deepEqual(reset.store, original)
  assert.deepEqual(stickerFace(setStickerFace(store, link, 'cover', 'new'), target.id),
    { label: '来信', cover: 'new' })
})
test('sticker illustration cannot retarget a file, run a program, smuggle geometry or hide a broken link', async (t) => {
  const { run } = await setup(t)
  const op = { kind: 'face', id: items[0].id, art: 'reading', caption: '取材笔记' }
  for (const extra of [
    { id: 'file-missing' }, { art: 'https://example.invalid/' }, { html: '<button>start</button>' },
    { caption: '写'.repeat(49) }, { caption: 'a\nb' }, { caption: ' ' }, { col: 1 }, { source: 'different' }
  ]) assert.throws(() => run([{ ...op, ...extra }]))
  assert.throws(() => run([op], {}, [], [{ ...items[0], unavailable: true }]))
  assert.throws(() => run([op, op]))
})
test('two windows must not combine a new drawing with the other author’s caption', async (t) => {
  const { run, mergeLayouts, stickerFace, setStickerFace } = await setup(t)
  const item = items[0]
  const op = { kind: 'face', id: item.id, art: 'reading', caption: '港口图鉴' }
  const initial = run([op]).store
  const picture = run([{ ...op, art: 'map' }], { ...initial }).store
  const caption = run([{ ...op, caption: '港口来信' }], { ...initial }).store
  assert.throws(() => mergeLayouts(initial, picture, caption), /conflict/i)
  const renamed = setStickerFace(initial, item, 'label', '夏天')
  assert.equal(stickerFace(mergeLayouts(initial, picture, renamed), item.id).label, '夏天')
  const older = { 'noven.sp3.faces': { [item.id]: { label: '旧版', illustration: 'unsupported' } } }
  assert.deepEqual(stickerFace(older, item.id), { label: '旧版' })
})
test('restoring one of several first illustrations still allows undo of the rest', async (t) => {
  const { run, setStickerFace, undoArrangement } = await setup(t)
  const { store } = run(items.map(({ id }) => ({ kind: 'face', id, art: 'chat', caption: '来信' })))
  const restore = undoArrangement({}, store, key)
  const remaining = setStickerFace(store, items[0], 'illustration', undefined)
  assert.deepEqual(restore(remaining), {})
  assert.deepEqual(restore({}), {})
})
test('a simultaneous photo and illustration cannot conceal the photo in either window', async (t) => {
  const { run, mergeLayouts, setStickerFace } = await setup(t)
  const tile = items[0]
  for (const initial of [{}, setStickerFace({}, tile, 'label', '新港')]) {
    const { store } = run([{ kind: 'face', id: tile.id, art: 'map', caption: '查看海图' }], { ...initial })
    const photo = setStickerFace(initial, tile, 'cover', 'photo')
    assert.throws(() => mergeLayouts(initial, photo, store), /conflict/i)
    assert.throws(() => mergeLayouts(initial, store, photo), /conflict/i)
  }
})
test('later manual artwork survives repeated group undo, including undo of a reset', async (t) => {
  const { run, setStickerFace, stickerFace, undoArrangement } = await setup(t)
  const paint = (art) => items.map(({ id }) => ({ kind: 'face', id, art, caption: '海边' }))
  const first = run(paint('studio')).store
  const second = run(paint('map'), { ...first }).store
  const photo = setStickerFace(second, items[0], 'cover', 'photo')
  const edited = setStickerFace(photo, items[1], 'illustration', undefined)
  const previous = undoArrangement(first, second, key)(edited)
  assert.deepEqual(stickerFace(previous, items[0].id), { cover: 'photo' })
  assert.deepEqual(stickerFace(previous, items[1].id), {})
  assert.deepEqual(stickerFace(previous, items[2].id), stickerFace(first, items[2].id))
  assert.deepEqual(undoArrangement({}, first, key)(previous), setStickerFace({}, items[0], 'cover', 'photo'))
  const clear = run([{ kind: 'face', id: items[0].id, art: 'reset' }], { ...first }).store
  const replacement = setStickerFace(clear, items[0], 'cover', 'new')
  assert.deepEqual(undoArrangement(first, clear, key)(replacement), replacement)
})
test('tree placements are references, the active desk accepts no forged item and a locked size stays put', async (t) => {
  const { run } = await setup(t)
  const { steps, store } = run([{ kind: 'portal', source: items[0].id, col: 2, row: 5 }])
  const link = steps[0].tiles[3]
  assert.notEqual(link.id, items[0].id)
  assert.equal(link.portalTarget.fileId, items[0].fileId)
  assert.equal(store[key].layout.A[3].id, link.id)
  assert.throws(() => run([{ kind: 'move', id: 'other', col: 0 }]))
  assert.throws(() => run([{ kind: 'resize', id: items[0].id, w: 4 }], {}, [], [{ ...items[0], locked: true }]))
  assert.throws(() => run([{ kind: 'move', id: items[0].id, col: 12 }]))
})

test('可见范围绑定原件，改名和移动位置不失效，同路径换件不能借用旧发言', async()=>{
  const {rememberVisible,visibleMatches,witnessedSelection}=await import('../src/frontend/canvas/desk-intent.ts')
  const ref={id:'file-岸边.md',fileId:'first',title:'岸边'}
  const other={id:'file-港口.md',fileId:'old'}
  const seen=rememberVisible([ref,other],[{id:ref.id}])
  assert.ok(visibleMatches(seen,[{...ref,title:'新名',row:2},{...other,fileId:'new'}]))
  assert.ok(visibleMatches(seen,[]))
  assert.ok(!visibleMatches(seen,[{...ref,fileId:'new'}]))
  assert.equal(witnessedSelection(seen,ref),ref)
  assert.equal(witnessedSelection(seen,other),undefined)
  assert.equal(witnessedSelection(seen,undefined),undefined)
  assert.equal(witnessedSelection(seen,{...ref,fileId:'new'}),undefined)
  const linked={...ref,portalTarget:other}
  const portals=rememberVisible([linked],[{id:linked.id}])
  assert.equal(witnessedSelection(portals,linked),linked)
  assert.equal(witnessedSelection(portals,{...linked,portalTarget:{...other,fileId:'replacement'}}),undefined)
  const missing={...ref,fileId:undefined}
  assert.equal(witnessedSelection(rememberVisible([missing],[missing]),missing),undefined)
  const unavailable={...ref,unavailable:true}
  assert.equal(witnessedSelection(rememberVisible([unavailable],[unavailable]),unavailable),undefined)
})

test('a handoff never applies an old drop to a hidden or replaced sticker, or to another page', async (t) => {
  const { deskHandoff } = await sourceModule(t, 'frontend/canvas/desk-handoff.ts')
  let cap = 'here'
  const press = deskHandoff({
    describe: () => ({ root: '/one', scope: scopeId, cap }),
    tiles: () => items,
  })
  const event = {}
  const rejected = () => assert.fail('no phantom undo entry')
  for (const after of [items.slice(1), [{ ...items[0], fileId: 'replacement' }, ...items.slice(1)]]) {
    press.take(event, items[0].id, () => {})
    assert.ok(press.deferDrop({ ...items[0], row: 4 }, false, rejected, new Map()))
    assert.equal(press.finishPress(event, after), undefined)
  }
  press.take(event, items[0].id, () => {})
  cap = 'other'
  assert.equal(press.deferDrop({ ...items[0], row: 4 }, false, rejected, new Map()), false)
  cap = 'here'
  const moves = []
  assert.ok(press.deferDrop({ ...items[0], row: 4 }, false, m => moves.push(m), new Map()))
  cap = 'other'
  const change = press.finishPress(event, items)
  assert.equal(change.after.layout.here[0].row, 4)
  assert.equal(change.after.layout.other, undefined)
  assert.equal(moves.length, 1)
  assert.equal(press.finishPress(event, items), undefined)
})

test('undo while waiting for a press is only honoured on the same page after a real save', async (t) => {
  const { deskHandoff } = await sourceModule(t, 'frontend/canvas/desk-handoff.ts')
  let cap = 'here'
  const press = deskHandoff({
    describe: () => ({ root: '/one', scope: scopeId, cap }),
    tiles: () => items,
  })
  const event = {}
  let undos = 0
  for (const target of ['stopped','other','here']) {
    cap = 'here'
    press.take(event, items[0].id, () => {})
    assert.ok(press.pendingUndo().revert())
    if (target === 'other') cap = 'other'
    press.finishPress(event, target === 'stopped' ? undefined : items, () => undos++)
    assert.equal(undos,target==='here'?1:0)
    assert.equal(press.pendingUndo(), undefined)
  }
})
