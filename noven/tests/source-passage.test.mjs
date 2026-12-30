import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesVisit, sourcePassage as locate } from '../src/frontend/assistant/source-passage.ts'
import { editFrames } from '../src/frontend/assistant/edit-frames.ts'
import { textDigest } from '../src/protocol/text-digest.ts'

const sourcePassage = (request, text, change) =>
  locate({ at: 10, ...request }, text, change && { at: 20, ...change }, {
    changedAt: change ? 20 : 9,
    revision: 'fresh'
  })
const path = '文案/中文/词条.ts'
const id = 'test-edit'
test('脚本写入只在返读命中整行后定位到新字，不猜原稿', async () => {
  const body = '灯塔\n海风从东边来'
  const digest = await textDigest('海风从东边来')
  const read = {start:2,end:2, digest, match:{offset:3,length:2}}
  const page = await sourcePassage({path,read},body)
  assert.equal(page.before, undefined)
  assert.equal(body.slice(...page.after.span), '东边')
  for(const match of [{offset:-1,length:1},{offset:0,length:8},{offset:0.5,length:4},{offset:3,length:-1}])
    assert.equal(await sourcePassage({path,read:{...read,match}},body),undefined)
  assert.equal(await sourcePassage({path,read},'手记\n海风从西边来'),undefined)
})
test('脚本与写盘同毫秒时必须同时核对项目、原件、版本和该行', async()=>{
  const text='海风从东边来'
  const original={fileId:'灯塔',revision:'52'}
  const match={offset:3,length:2,original}
  const read={start:1,end:1,digest:await textDigest(text),match}
  const address={path,at:100,session:'甲',root:'书',turn:'1',read}
  const live={session:'甲',root:'书',work:{turn:'1',edits:[]}}
  const version={changedAt:100,revision:'52'}
  assert.equal(matchesVisit(address,live,'灯塔',100),true)
  assert.equal(matchesVisit(address,live,'同名新稿',100),false)
  assert.equal(matchesVisit(address,{...live,root:'别处'},'灯塔',100),false)
  assert.equal(matchesVisit(address,live,'灯塔',101),false)
  assert.deepEqual((await locate(address,text,undefined,version)).after.span,[3,5])
  assert.equal(await locate(address,text,undefined,{...version,revision:'别的'}),undefined)
  assert.equal(await locate(address,text+'了',undefined,version),undefined)
  assert.equal(await locate({...address,read:{...read,match:undefined}},text,undefined,version),undefined)
})

const line = (kind, text, line) => ({ kind, text, line })
const request = { path, edit: { id, region: 0 } }
test('回看时先核对树上的原件，不能先指向同名新稿再退出', () => {
  const address = { ...request, at: 20, root: '图书', session: '甲', turn: '第一轮' }
  const original = { fileId: '原文件' }
  const edit = { path, at: 21, changeKind: 'edited', original }
  const live = { root: '图书', session: '甲', work: { turn: '第一轮', edits: [edit] } }
  assert.equal(matchesVisit(address, live, '原文件'), true)
  assert.equal(matchesVisit(address, live, '同名新稿'), false)
  const sameTick = { ...address, at: edit.at }
  const noReceipt = { ...live, work: { ...live.work, edits: [{ ...edit, original: undefined }] } }
  assert.equal(matchesVisit(sameTick, noReceipt, '原文件', edit.at), false)
  assert.equal(matchesVisit(sameTick, live, '原文件', edit.at), true)
  assert.equal(matchesVisit(sameTick, live, '同名新稿', edit.at), false)
  assert.equal(matchesVisit(address, { ...live, session: '乙' }, '原文件'), false)
  assert.equal(matchesVisit(address, { ...live, work: { ...live.work, turn: '第二轮' } }, '原文件'), false)
  assert.equal(matchesVisit(address, null, '原文件'), false)
  assert.equal(matchesVisit(address, { ...live, work: { ...live.work, edits: [{ ...edit, changeKind: 'deleted' }] } }, '同名新稿'), false)
  const read = { ...live, work: { turn: '第一轮', edits: [], read: { at: 20, originals: [{ path, file: original }] } } }
  assert.equal(matchesVisit({ ...address, edit: undefined, read: {} }, read, '同名新稿'), false)
  assert.equal(matchesVisit({ ...address, edit: undefined, read: {} }, read, '原文件'), true)
})

test('先读甲再读乙，较早的甲只有在树上能确认原件时才可指向', () => {
  const earlier = { path, at: 20, root: '图书', session: '甲', turn: '第一轮' }
  const live = { root: '图书', session: '甲', work: { turn: '第一轮', edits: [], read: { at: 22, paths: ['乙.md'] } } }
  for (const visit of [earlier, { ...earlier, read: {} }]) {
    assert.equal(matchesVisit(visit, live, '只剩路径'), false)
    assert.equal(matchesVisit(visit, live, '同名新稿', 21), false)
    assert.equal(matchesVisit(visit, live, '同毫秒', 20), false)
    assert.equal(matchesVisit(visit, live, '原文件', 19), true)
  }
  assert.equal(matchesVisit({ ...earlier, edit: {} }, live, '没有修改记录', 19), false)
})

const change = { id, path, lines: [line('del', "  '新建项目',", 2), line('add', "  '新建',", 2)] }
const before = "第一行\n  '新建项目',\n最后一行"
const after = "第一行\n  '新建',\n最后一行"
const quote = (page) => page.text.slice(...page.span)

test('读到的段落和文稿逐字相符才定位，快速改完仍能看刚读到的旧字', async () => {
  const digest = await textDigest("  '新建项目',")
  const read = { path, read: { start: 2, end: 2, digest } }
  assert.equal(quote((await sourcePassage(read, before)).after), "  '新建项目',")
  assert.equal(await sourcePassage(read, after), undefined)
  assert.equal((await sourcePassage(read, after, change)).after.text, before)
  assert.equal(await sourcePassage(read, after, { ...change, path: '另一份' }), undefined)
  assert.equal(await sourcePassage(read, after.replace('新建', '创建'), change), undefined)
})

test('删除没有末尾换行的最后一行，落点仍在剩下的原文里', async () => {
  const page = await sourcePassage(request, '前文', { id, path, lines: [line('context','前文',1),line('del','末行',2)] })
  assert.equal(page.before.text, '前文\n末行')
  assert.equal(page.before.line, 2)
  assert.equal(page.after.line, 1)
  assert.deepEqual(page.after.span, [2,2])
})

test('单独插入或删除空行，光标提示变化的那一行，不借用相邻正文', async () => {
  const above = line('context', '前文', 1)
  for (const add of [true, false]) {
    const lines = [above, line(add ? 'add' : 'del', '', 2), line('context', '后文', add ? 3 : 2)]
    const final = add ? '前文\r\n\r\n后文' : '前文\r\n后文'
    const page = await sourcePassage(request, final, { id, path, lines })
    const steps = Array.from(editFrames(page.before, page.after))
    assert.deepEqual(
      steps.map((f) => [f.phase, f.line, quote(f)]),
      [[add ? 'fade-in' : 'fade-out', 2, '']]
    )
    assert.equal(steps[0].text, '前文\n\n后文')
    assert.equal(page.after.text, final.replaceAll('\r', ''))
  }
})

test('当同一页的别处包含敏感赋值时不自动打开整页', async () => {
  for (const tag of [
    'password = "sample string"',
    'account_key: "sample"',
    '"access_token": "fake"',
    '--api-key sample',
    'https://user:pass@example.test/path'
  ]) {
    assert.equal(await sourcePassage(request, after + '\n' + tag, change), undefined)
  }
})
test('同一行只选中变化的两个字，删去后保留引号前的插入点', async () => {
  const pair = await sourcePassage(request, after, change)
  assert.equal(pair.before.text, before)
  assert.equal(quote(pair.before), '项目')
  assert.equal(quote(pair.after), '')
  assert.equal(pair.before.span[0], pair.after.span[0])
  assert.equal(pair.before.line, 2)
  assert.equal(pair.after.text, after)
})
test('一份文件有两处修改，前面改完后才显示下一处', async () => {
  const lines = [
    line('del', '旧', 1),
    line('add', '新', 1),
    line('context', '中间', 2),
    line('del', '早', 3),
    line('add', '晚', 3)
  ]
  const first = await sourcePassage(request, '新\n中间\n晚', { id, path, lines })
  const second = await sourcePassage({ path, edit: { id, region: 1 } }, '新\n中间\n晚', {
    id,
    path,
    lines
  })
  assert.equal(first.before.text, '旧\n中间\n早')
  assert.equal(first.after.text, '新\n中间\n早')
  assert.equal(first.after.text, second.before.text)
  assert.equal(second.after.text, '新\n中间\n晚')
})
test('同一份改动有相隔很远的两段，间隔原样保留，先后改各自所在行', async () => {
  const middle = Array.from({ length: 20 }, (_, i) => '未改动的正文' + i)
  const lines = [
    line('del', '白灯', 1), line('add', '红灯', 1),
    line('gap', ''),
    line('del', '末班车', 22), line('add', '末班船', 22)
  ]
  const final = ['红灯', ...middle, '末班船'].join('\n')
  const first = await sourcePassage(request, final, { id, path, lines })
  const second = await sourcePassage({ path, edit: { id, region: 1 } }, final, { id, path, lines })
  assert.equal(first.before.text, ['白灯', ...middle, '末班车'].join('\n'))
  assert.equal(first.after.text, second.before.text)
  assert.equal(second.after.text, final)
  assert.equal(second.before.line, 22)
  assert.equal(quote(second.before), '车')
  for (const row of [line('add', '末班船'), line('add', '末班船', 19)]) {
    assert.equal(await sourcePassage(request, final, { id, path, lines: [...lines.slice(0, -1), row] }), undefined)
  }
})

test('整行删除核对相邻行，截断、无定位、重复和无关记录不能冒充原件', async () => {
  const deletion = { id, path, lines: [line('del', '删掉', 1), line('context', '保留', 1)] }
  assert.equal((await sourcePassage(request, '保留', deletion)).before.text, '删掉\n保留')
  assert.equal(await sourcePassage(request, '不同', deletion), undefined)
  for (const invalid of [
    { ...change, clipped: true },
    { ...change, id: 'other' },
    { ...change, path: 'other' },
    { id, path, lines: [line('del', '删掉', 1)] },
    { id, path, lines: [line('add', '同一行')] }
  ]) {
    assert.equal(await sourcePassage(request, '同一行\n同一行', invalid), undefined)
  }
  assert.equal(await sourcePassage(request, after + '\nAPI_KEY=value', change), undefined)
})

test('同名文件后续变化、版本不同或相邻原文不符时，不拼接过时片段', async () => {
  const body = "  '新建项目',"
  const read = { path, read: { start: 2, end: 2, digest: await textDigest(body) } }
  assert.equal(await sourcePassage({ ...read, at: 1 }, before), undefined)
  assert.equal(await sourcePassage(request, after, { ...change, at: 9 }), undefined)
  assert.equal(
    await sourcePassage(request, after, { ...change, original: { revision: 'stale' } }),
    undefined
  )
  const inconsistent = { ...change, lines: [line('context', '另一行', 1), ...change.lines] }
  assert.equal(await sourcePassage(request, after, inconsistent), undefined)
  assert.equal(await sourcePassage(read, after, inconsistent), undefined)
})

test('短句从右向左删，留空后从左向右写，组合字符不拆开', () => {
  const page = (part) => ({ text: '前' + part + '后', span: [1, 1 + part.length], line: 1 })
  const old = page('甲👩🏻‍💻')
  const next = page('新é')
  const frames = Array.from(editFrames(old, next))
  assert.deepEqual(
    frames.map((f) => f.text),
    ['前甲后', '前后', '前新后', '前新é后']
  )
  assert.deepEqual(
    frames.map((f) => f.phase),
    ['erase', 'erase', 'type', 'type']
  )
  assert.deepEqual(frames.map(quote), ['甲', '', '新', '新é'])
  assert.deepEqual(old, page('甲👩🏻‍💻'))
  assert.deepEqual(next, page('新é'))
  assert.deepEqual(Array.from(editFrames(page(''), page('字'))).map(quote), ['字'])
  assert.deepEqual(Array.from(editFrames(page('文字'), page(''))).map(quote), ['文', ''])
})
test('多行、长句或行尾移动时只淡出原文、淡入结果，不拼中间状态', () => {
  const page = (text) => ({ text, span: [0, text.length], line: 1 })
  for (const old of [page('两\n行'), page('篇'.repeat(200)), { ...page('行\n'), span: [0, 1] }]) {
    const frames = Array.from(editFrames(old, page('新')))
    assert.deepEqual(
      frames.map((f) => [f.phase, f.text]),
      [
        ['fade-out', old.text],
        ['fade-in', '新']
      ]
    )
  }
})

test('同一处读取以后连续写入两次，不能用末次改动推算更早的全文', async () => {
  const read = { path, read: { start: 3, end: 3, digest: await textDigest('最后一行') } }
  const today = after.replace('第一行', '后来改过的第一行')
  assert.equal(await sourcePassage(read, today, { ...change, priorAt: 15 }), undefined)
  assert.equal(await sourcePassage(read, today, { ...change, priorAt: 10 }), undefined)
  assert.equal(await sourcePassage(read, today, { ...change, priorAt: 0 }), undefined)
  assert.equal(
    (await sourcePassage(read, today, { ...change, priorAt: 5 })).after.text,
    before.replace('第一行', '后来改过的第一行')
  )
  assert.equal(
    await locate({ ...read, at: 20 }, today, undefined, { changedAt: 20, revision: 'new' }),
    undefined
  )
})

test('同一个文件先后改两次，按写入顺序看原文，缺的那一步不补猜', async () => {
  const first = { ...change, at: 12, changeKind: 'edited' }
  const final = after.replace('新建', '创建')
  const last = {
    id: 'second', path, changeKind: 'edited', at: 20, priorAt: 12,
    lines: [line('del', "  '新建',", 2), line('add', "  '创建',", 2)]
  }
  const load = (step, earlier, newest = last) =>
    locate({ at: 10, ...step }, final, newest, { changedAt: 19, revision: 'fresh' }, earlier)
  const read = { path, read: { start: 2, end: 2, digest: await textDigest("  '新建项目',") } }
  assert.equal((await load(read, [first])).after.text, before)
  const shown = await load(request, [first])
  assert.equal(shown.before.text, before)
  assert.equal(shown.after.text, after)
  const second = await load({ path, edit: { id: 'second', region: 0 } }, [first])
  assert.equal(second.before.text, after)
  assert.equal(second.after.text, final)
  assert.equal(await load(request, []), undefined)
  assert.equal(await load(request, [{ ...first, path: '别处' }]), undefined)
  assert.equal(await load(request, [{ ...first, clipped: true }]), undefined)
  assert.equal(await load(read, [first], { ...last, priorAt: 0 }), undefined)
  assert.equal(await load(read, [first], { ...last, changeKind: 'renamed' }), undefined)
})

test('覆盖写入只有新稿时只显示成稿，不能把原稿当空白', async () => {
  const written = { path, id, changeKind: 'edited', lines: [line('add', '新正文', 1)] }
  const page = await sourcePassage(request, '新正文', written)
  assert.equal(page.before, undefined)
  assert.equal(page.after.text, '新正文')
  const read = { path, read: { start: 1, end: 1, digest: await textDigest('') } }
  assert.equal(await sourcePassage(read, '新正文', written), undefined)
  assert.equal(
    (await sourcePassage(request, '新正文', { ...written, changeKind: 'added' })).before.text,
    ''
  )
})
