import test from 'node:test'
import assert from 'node:assert/strict'
import { originalMessageKey } from '../src/protocol/intelligence.ts'
import { reserve, decide, adjustment } from '../src/intelligence/original-sequence.ts'
import { promptAt, nextPrompt, restorePosition } from '../src/protocol/recordPosition.ts'

// The shared labels select the language once when the module loads.
globalThis.document = { documentElement: { lang: 'zh' } }
const { receipts, reconcile, settle } = await import('../src/frontend/assistant/readback.ts')
delete globalThis.document

const message = (role, text, fields) => ({ kind: 'message', role, text, pending: false, ...fields })
const ask = message('user', '船到哪了？')
const answer = (fields) => message('assistant', '到港了。', fields)
const pending = { ticket: 'first', text: ask.text, stage: 'syncing' }
const page = (entries, state = 'done') => ({ entries, state, limited: false })
const check = (rows, state) => reconcile([pending], page([ask, ...rows], state), new Map())

test('a successful receipt leaves the message open until the answer itself has finished', () => {
  for (const state of ['running', 'streaming', 'failed', 'error', 'cancelled', 'canceled', 'stopped', 'unknown']) {
    assert.deepEqual(check([answer({ state })]), [pending], state)
  }
  for (const state of ['completed', 'success', 'done']) {
    assert.deepEqual(check([answer({ state })]), [], state)
  }
  for (const fields of [{ pending: true }, { shortened: true }, { text: ' \n' }, { role: 'system' }]) {
    assert.deepEqual(check([answer({ state: 'completed', ...fields })]), [pending], JSON.stringify(fields))
  }
})

test('a host without individual message states needs a finished turn for the last reply', () => {
  for (const state of ['', 'waiting', 'blocked', 'working', 'failed', 'cancelled', 'unknown']) {
    assert.deepEqual(check([answer()], state), [pending], state)
  }
  assert.deepEqual(check([answer({ state: 'done' })], 'working'), [pending])
  assert.deepEqual(check([answer()]), [])
  assert.deepEqual(check([answer({ state: 'done' })], 'idle'), [])
  const next = message('user', '下一段呢？')
  assert.deepEqual(check([answer({ state: 'completed' }), next], 'working'), [])
})

test('a new prompt cannot turn unconfirmed progress into a finished answer', () => {
  const progress = message('assistant', '我去看一下航线。')
  const next = message('user', '下一段呢？')
  const attempts = new Map()
  const waiting = reconcile([pending], page([ask, progress], 'working'), attempts)
  assert.deepEqual(waiting, [pending])
  assert.deepEqual(reconcile(waiting, page([ask, progress, next], 'working'), attempts), [pending])
  assert.deepEqual(reconcile(waiting, page([ask, progress, next, answer()]), attempts), [pending])
})

test('an earlier progress message cannot replace a missing final answer', () => {
  const progress = message('assistant', '我去查一下。')
  for (const last of [answer({ state: 'failed' }), answer({ state: 'running' }), answer({ shortened: true }),
    answer({ text: '' }), { kind: 'tool', text: 'read', state: 'completed' }, answer({ text: 'Viewed image\n[image]' }),
    answer({ text: 'Ran subagent pier' }), { kind: 'approval', pending: true }, { kind: 'error', text: '断开' }]) {
    assert.deepEqual(check([progress, last]), [pending], JSON.stringify(last))
  }
  assert.deepEqual(check([progress, { kind: 'tool', text: 'read' }, answer()]), [])
})

test('a later answer cannot acknowledge an earlier failed turn, even for repeated text', () => {
  const first = [ask, answer({ state: 'cancelled' })]
  const second = { ...pending, ticket: 'second', ...nextPrompt(page(first), [pending], ask.text) }
  const both = reconcile([pending, second], page([...first, ask, answer()]), new Map())
  assert.deepEqual(both, [pending])
  const steer = message('user', '一起看潮汐。')
  const steering = { ...pending, ticket: 'steer', text: steer.text, steer:true }
  assert.deepEqual(reconcile([pending, steering], page([ask, steer, answer()]), new Map()), [])
  assert.deepEqual(check([answer({ state: 'running' }), steer, answer()]), [pending])
})

test('limited polling keeps the receipt for a later read but never sends it back to the host queue', () => {
  const attempts = new Map()
  const queue = [{ ...pending, stage: 'queued' }]
  assert.deepEqual(reconcile(queue, page([ask, answer()]), attempts), queue)
  let rows = [pending]
  for (let i = 1; i <= 10; i++) {
    rows = reconcile(rows, page([ask, answer({ state: 'failed' })]), attempts)
    assert.equal(rows[0]?.stage, i < 10 ? 'syncing' : 'unseen')
  }
  const restored = receipts(JSON.parse(JSON.stringify(rows)))
  assert.deepEqual(reconcile(restored, page([ask, answer({ state: 'running' })]), new Map()), restored)
  assert.deepEqual(reconcile(restored, page([ask, answer()]), new Map()), [])
})

const row = (id, occurrence, stage = 'queued', text = '继续') => ({ ticket: id, text, occurrence, stage })
const again = message('user', '继续')
const complete = answer({ state: 'completed' })

test('on older local receipts only a refused ticket removes its place from later instances of exactly that prompt', () => {
  const first = row('one', 2)
  const second = row('two', 3, 'syncing')
  const other = row('file', 3, 'queued', '继续\n\n引用 文档')
  const before = row('older', 1, 'unseen')
  const third = row('three', 4, 'unseen', ' 继续 ')
  const queue = [before, first, other, second, third]
  const same = settle(queue, first, 'refused')
  assert.deepEqual(same, [before, other, { ...second, occurrence: 2 }, { ...third, occurrence: 3 }])
  assert.deepEqual(settle(same, first, 'refused'), same, 'a repeated verdict cannot remove another position')
  assert.equal(second.occurrence, 3)
  const history = page([again, complete, again, answer({ state: 'failed' }), again, complete])
  assert.deepEqual(reconcile(receipts(same), history, new Map()), [other, { ...second, occurrence: 2 }])
  for (const outcome of ['timed_out', 'unproven', 'failure', 'cancellation', 'fenced', 'success', '', 'other']) {
    const result = settle(queue, first, outcome)
    assert.equal(result.find(r => r.ticket === second.ticket), second, outcome)
    assert.equal(result.at(-1), third, outcome)
    if (outcome === 'timed_out') assert.deepEqual(result, queue)
  }
})

const key = await originalMessageKey('user', again.text)
const signed = async (entries, limited = true) => ({
  ...page(await Promise.all(entries.map(async row => ({
    ...row, ...(!row.shortened && { key: await originalMessageKey(row.role, row.text) })
  })))),
  limited,
})
const turn = n => [message('user', '第' + n + '段？'), message('assistant', '段落' + n, { state:'completed' })]
const context = Array.from({length:49}, (_,i) => turn(i)).flat()
const send = (id, before, earlier = []) =>
  ({ ticket: id, text: again.text, stage: 'syncing', ...nextPrompt(before, earlier, again.text, key) })

function staged(rows) {
  return { slots: rows.map(row => ({ ticket:row.ticket, owner:'甲', waiting:true, position:restorePosition(row) })), recent:[] }
}
function refusedFirst(rows) {
  const order = staged(rows)
  const first = order.slots[0]
  decide(order, first, 'refused')
  decide(order, first, 'refused')
  return order.slots.map(({ticket,position})=>({ ticket, text: again.text, stage:'syncing', ...position }))
}

test('a rejected message takes no slot even when its successor is still awaiting a ticket', async () => {
  const before = await signed([again,complete],false)
  const first = send('first',before)
  const second = send('second',before,[first])
  const different = await originalMessageKey('user','继续查')
  for(const sequence of [[0,1],[1,0]]) {
    const order = staged([first,second])
    const issued = order.slots.slice()
    const flight = reserve(order, '乙', before, again.text, key)
    const other = reserve(order, '甲', before, '继续查', different)
    assert.equal(flight.position.occurrence,4)
    for (const index of sequence) decide(order,issued[index],'refused')
    assert.equal(flight.position.occurrence,2)
    assert.equal(other.position.occurrence,1)
    const accepted = { ...row('third',2,'syncing'), ...flight.position }
    const latest = await signed([again,complete,again,complete],false)
    assert.deepEqual(reconcile(receipts([accepted]),latest,new Map()),[])
    const missing = { ...page([again,complete]), limited:true }
    const legacy = receipts([{ ...row('third',2,'syncing'), previousDistance:13 }])
    assert.deepEqual(reconcile(legacy,missing,new Map()),legacy,'distance alone is no evidence of continuity')
  }
  for (const outcome of ['timed_out','unproven','failure','cancellation','fenced','success']) {
    const order = staged([first,second])
    const flight = reserve(order,'乙',before,again.text,key)
    decide(order,order.slots[0],outcome)
    assert.equal(flight.position.occurrence,4)
  }
})

test('a later identical answer does not stand in for an earlier unresolved place in line', () => {
  const one = row('one', 1)
  const two = row('two', 2, 'syncing')
  const history = page([again, answer({ state: 'running' }), again, complete])
  const waiting = reconcile([one, two], history, new Map())
  assert.deepEqual(waiting, [one, two])
  const fixed = settle(waiting,one,'refused')
  const restored = receipts(JSON.parse(JSON.stringify(fixed)))
  assert.deepEqual(reconcile(restored, history, new Map()), restored)
  assert.deepEqual(reconcile(restored, page([again, complete, again, complete]), new Map()), [])
  const different = row('other', 1, 'queued', '出海')
  assert.deepEqual(reconcile([different, two], history, new Map()), [different])
})

test('two equal queued prompts keep their own replies when an old match leaves the host window', async () => {
  for (const limited of [true, false]) {
    const start = await signed([again, complete, ...context], limited)
    const first = send('first', start)
    const second = send('second', start, [first])
    assert.deepEqual([first.occurrence,second.occurrence], [2,3])
    const saved = JSON.stringify([first, second])
    assert.doesNotMatch(saved, /段落|第48段|到港/, 'do not duplicate history in the draft')
    const latest = async (...rows) => signed([...context, ...rows].slice(-100))
    const both = receipts(JSON.parse(saved))
    const partial = await latest(again, complete, again, answer({state:'running'}), again, complete)
    assert.deepEqual(reconcile(both, partial, new Map()), [second])
    const finished = await latest(again, complete, again, complete, again, complete)
    assert.deepEqual(reconcile(receipts([second]), finished, new Map()), [])
    assert.deepEqual([first.occurrence,second.occurrence], [2,3], 'sliding the window cannot renumber the queue')
    const alone = await latest(again, complete)
    const early = send('third', alone, both)
    assert.equal(early.occurrence, 3, 'the next position uses the common history, never a stale absolute count')
    const refused = refusedFirst(both)
    assert.deepEqual(reconcile(receipts(refused), alone, new Map()), [])
  }
})

test('keep the reminder if the original prompt or the only shared passage is missing or ambiguous', async () => {
  const original = await signed(context)
  const pending = send('one', original)
  const partial = await signed([...context, again, answer({ state:'running' })])
  const attempts = new Map()
  let rows = [pending]
  for(let i = 0; i < 10; i++) rows = reconcile(rows, partial, attempts)
  const restored = receipts(JSON.parse(JSON.stringify(rows)))
  assert.equal(restored[0].stage, 'unseen')
  const unrelated = Array.from({length:49}, (_,i) => turn(i+100)).flat()
  const ambiguous = [...context.slice(-4), ...turn(108), ...context.slice(-4)]
  for (const segment of [unrelated, ambiguous, [], context.slice(-1)]) {
    const later = await signed([...segment, again, complete])
    assert.deepEqual(reconcile(restored, later, new Map()), restored)
  }
  const repeatedBefore = await signed(ambiguous)
  const uncertain = send('ambiguous', repeatedBefore)
  assert.equal(promptAt(await signed([...context, again, complete]), uncertain), -1)
  assert.deepEqual(reconcile(restored, await signed([...context, again, complete]), new Map()), [])
})

test('cancelled or failed original calls keep their order across recovery and restart before history arrives', async () => {
  const start = await signed(context, false)
  const first = send('first', start)
  for (const status of ['failure', 'cancellation', 'fenced', 'unproven', 'refused']) {
    const queue = staged([first])
    decide(queue,queue.slots[0],status)
    const holds = JSON.parse(JSON.stringify(queue.slots)).map(s=>s.position)
    assert.doesNotMatch(JSON.stringify(holds), /继续|段落|第48段|first/)
    const second = send('second', start, holds)
    const refused = status === 'refused'
    assert.equal(second.occurrence, refused ? 1 : 2, status)
    const history = await signed([...context, ...(refused ? [] : [again, answer({state:'cancelled'})]), again, complete].slice(-100))
    assert.deepEqual(reconcile([second], history, new Map()), [])
    assert.ok(holds.every(position=>promptAt(history, position)>=0))
  }
})

test('take the nearest distinctive passage, even across a long run of folded tool events', async () => {
  const tools = Array.from({length:91}, () => ({kind:'tool', text:'read', state:'completed'}))
  const messages = [ask, answer(), message('user','接下来呢？'), answer({state:'running'})]
  const start = await signed([again, complete, ...tools, ...messages])
  start.state = 'working'
  const position = send('next', start)
  const latest = await signed([...tools.slice(4), ...messages.slice(0,-1), answer(), again,
    message('user','顺便看看码头'), complete])
  const extra = message('user','顺便看看码头')
  const extraKey = await originalMessageKey('user',extra.text)
  const steering = { ticket:'steer', text:extra.text, stage:'syncing', steer:true, ...nextPrompt(start,[position],extra.text,extraKey) }
  assert.deepEqual(reconcile([position,steering], latest, new Map()), [])
})

test('a shortened question between the shared passage and the match may be the actual prompt', async () => {
  const before = await signed(context)
  const item = send('target', before)
  const abbreviated = { ...again, text:'继', shortened:true }
  const history = await signed([...context.slice(2), abbreviated, answer({state:'cancelled'}), again, complete])
  assert.deepEqual(reconcile([item], history, new Map()), [item])
})

test('a familiar pair in a conflicting conversation is not continuous history', async () => {
  const start = await signed(context)
  const item = send('one', start)
  const conflict = await signed([...turn('另一段'), ...context.slice(-2), again, complete])
  assert.equal(promptAt(conflict, item), -1)
  const cropped = await signed([...context.slice(-2), again, complete])
  assert.deepEqual(reconcile([item], cropped, new Map()), [])
  const repeated = await signed([...context, ...context.slice(-2)])
  const unclear = send('unclear', repeated)
  assert.equal(promptAt(cropped, unclear), -1, 'a repeated tail could refer to two different starting points')
})

test('four matching lines at the end of conflicting histories are still not a shared window', async () => {
  const before = await signed(context)
  const target = send('first', before)
  const conflict = await signed([...turn('明显不同'), ...context.slice(-4), again, complete])
  assert.equal(promptAt(conflict, target), -1)
  const repeated = await signed([...context.slice(-4), ...turn(52), ...context.slice(-4), again, complete])
  assert.equal(promptAt(repeated, target), -1)
})

test('a gap between two identical sends cannot give the first reply to the second ticket', async () => {
  const start = await signed(context)
  const changed = Array.from({length:48}, (_,i) => turn(i+100)).flat()
  const first = { ...send('earlier', start), stage:'queued' }
  const second = send('later', await signed(changed), [first])
  const history = await signed([...changed, again, complete, again, answer({state:'running'})])
  const saved = receipts(JSON.parse(JSON.stringify([first,second])))
  const settled = settle(saved,saved[0],'success')
  assert.deepEqual(reconcile(settled, history, new Map()).map(r=>r.ticket), ['earlier','later'])
  const rejected = refusedFirst(saved)
  assert.deepEqual(reconcile(rejected, await signed([...changed,again,complete]), new Map()), [])
})

test('retaining a manually checked but absent prompt protects the next manual send', async () => {
  const before = await signed([], false)
  const first = { ...send('earlier', before), stage:'unseen' }
  const queue = staged([first])
  decide(queue,queue.slots[0],'success')
  assert.deepEqual(settle([first],first,'checked'),[])
  const next = send('later',before,queue.slots.map(s=>s.position))
  assert.equal(next.occurrence, 2)
  const history = await signed([again, complete, again, answer({state:'running'})], false)
  assert.deepEqual(reconcile([next], history, new Map()), [next])
})

test('a cancellation can arrive before an older refusal at the same visible position in different windows', async () => {
  const before = await signed([again, complete, ...context])
  const after = await signed([...context, ...turn(50)])
  const first = { ...send('first', before), stage:'queued' }
  const second = { ...send('second', after, [first]), stage:'queued' }
  assert.equal(first.occurrence, 2)
  assert.equal(second.occurrence, 2)
  const queue = staged([first,second])
  decide(queue,queue.slots[1],'cancellation')
  decide(queue,queue.slots[0],'refused')
  const third = send('third',after,queue.slots.map(s=>s.position))
  assert.equal(third.occurrence, 2)
  const history = await signed([...after.entries.slice(4), again, answer({state:'cancelled'}), again, complete])
  assert.deepEqual(reconcile([third], history, new Map()), [])
})

test('a shortened question before a verified boundary does not invalidate later questions', async () => {
  const earlier = [{ ...again, shortened:true }, answer(), ...turn(1)]
  const start = await signed(earlier, false)
  const next = send('later', start)
  const end = await signed([...earlier, again, complete], false)
  assert.deepEqual(reconcile([next], end, new Map()), [])
})

test('only the missing predecessor blocks later twins that share their own history', async () => {
  const start = await signed(context)
  const nextWindow = await signed(Array.from({length:46}, (_,i)=>turn(300+i)).flat())
  const first = { ...send('earliest', start), stage:'queued' }
  const second = send('second', nextWindow, [first])
  const third = send('third', nextWindow, [first,second])
  const final = await signed([...nextWindow.entries, again, complete, again, complete])
  const entries = receipts(JSON.parse(JSON.stringify([first,second,third])))
  const refused = refusedFirst(entries)
  assert.deepEqual(reconcile(receipts(refused), final, new Map()), [])
  assert.deepEqual(reconcile(refused, await signed([...nextWindow.entries,again,complete]),new Map())
    .map(item=>item.ticket), ['third'])
})

test('a longer coincidental overlap cannot override a second possible position', async () => {
  const progress = [message('user', '进度？'), message('assistant', '还没完成。')]
  const stopped = [again, message('assistant', '已停止。', {state:'cancelled'})]
  const suffix = [...progress, ...stopped, ...progress]
  const start = await signed([...context.slice(0,94), ...suffix])
  const next = send('ambiguous', start)
  const fresh = await signed([...suffix, again, complete, ...context.slice(0,92)])
  assert.equal(promptAt(fresh, next), -1, 'both two and six lines fit the shared boundary')
  const reopened = receipts(JSON.parse(JSON.stringify([next])))
  assert.deepEqual(reconcile(reopened, fresh, new Map()), reopened)
})

test('a delayed local refusal never shifts a position the original conversation already corrected',async()=>{
  const before = await signed([],false)
  const refused = { ...send('a',before), stage:'queued' }
  const accepted = send('b',before)
  const later = send('c',before,[accepted])
  const remaining = settle([refused,later],refused,'refused')
  assert.equal(remaining[0].occurrence,2)
  assert.deepEqual(reconcile(remaining,await signed([again,complete],false),new Map()),remaining)
})

test('a pending cross-project correction needs this exact ticket and sequence, even after reopening',async()=>{
  const before = await signed([],false)
  const first = send('a',before)
  const second = { ...send('b',before,[first]), checking:true }
  const order = staged([first,second])
  decide(order,order.slots[0],'refused')
  const { ticket,position } = adjustment(order.slots[0])
  const view = await signed([again,complete],false)
  const reopened = receipts(JSON.parse(JSON.stringify([second])))
  for (const confirmed of [{},{a:position},{b:{...position,serial:99}}]) {
    assert.deepEqual(reconcile(reopened,{...view,confirmed},new Map()),[second])
  }
  assert.deepEqual(reconcile(reopened,{...view,confirmed:{[ticket]:position}},new Map()),[])
})

test('adjacent ordinary repeats and one answer cannot sign off either project, even when checked separately',async()=>{
  const before=await signed([],false)
  const a=send('a',before)
  const b=send('b',before,[a])
  const shared=await signed([again,again,complete],false)
  for (const list of [[a],[b],[a,b]]) {
    assert.deepEqual(reconcile(list,shared,new Map()),list)
    let pending=receipts(JSON.parse(JSON.stringify(list)))
    const checks=new Map()
    for(let i=0;i<10;i++) pending=reconcile(pending,shared,checks)
    assert.equal(pending.length,list.length)
    assert.ok(pending.every(row=>row.stage==='unseen'))
    const updated=await signed([again,complete,again,complete],false)
    assert.deepEqual(reconcile(pending,updated,new Map()),[])
  }
})

test('a regular queued follow-up and an explicitly delivered steering instruction differ after reopening',()=>{
  const extra = message('user','顺便看看春潮。')
  const second = { ...pending, text:extra.text, ticket:'later', occurrence:1 }
  const combined=page([ask,extra,answer()])
  assert.deepEqual(reconcile([pending,second],combined,new Map()),[pending])
  const steered=receipts(JSON.parse(JSON.stringify([{...pending,occurrence:1},{...second,steer:true}])))
  assert.deepEqual(reconcile(steered,combined,new Map()),[])
  const queued={...second,stage:'queued',steer:true}
  assert.deepEqual(reconcile([pending,queued],combined,new Map()),[pending,queued])
  const unknown={...second,steer:true,checking:true,serial:4}
  assert.deepEqual(reconcile([pending,unknown],combined,new Map()),[pending,unknown])
})
