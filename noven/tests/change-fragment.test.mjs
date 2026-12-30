import test from 'node:test'
import assert from 'node:assert/strict'
import { changesInContext, stickerFragment } from '../src/frontend/assistant/change-fragment.ts'

test('keep a whole word on a small card and the exact diff in the document', () => {
  const change = (a, b) => [
    { kind: 'del', text: a },
    { kind: 'add', text: b }
  ]
  const content = change('海风吹进窗户。', '晚风吹进窗户。')
  assert.deepEqual(stickerFragment(content), change('海风', '晚风'))
  assert.deepEqual(
    changesInContext(content).map((r) => r.text),
    ['海', '晚']
  )
  assert.deepEqual(stickerFragment(change('Turn lights on', 'Turn light on')), [
    { kind: 'del', text: 's' }
  ])
  assert.deepEqual(stickerFragment(change('The dog slept.', 'The dogs slept.')), [
    { kind: 'add', text: 's' }
  ])
  assert.deepEqual(
    stickerFragment([
      { kind: 'del', text: '晨雾' },
      { kind: 'gap', text: '' },
      { kind: 'add', text: '晚钟' }
    ]),
    [{ kind: 'del', text: '晨雾' }]
  )
})

test('the original patch stays intact, including Unicode boundaries and a gap', () => {
  const input = [
    { kind: 'context', text: '' },
    { kind: 'del', text: '你好，👩🏽‍🎓！' },
    { kind: 'add', text: '你好，👩🏽‍🎨！' },
    { kind: 'gap', text: '' },
    { kind: 'context', text: '等潮' }
  ]
  const before = structuredClone(input)
  const rows = changesInContext(input)
  assert.equal(rows[0].before, '你好，')
  assert.equal(rows[0].text, '👩🏽‍🎓')
  assert.equal(rows[1].text, '👩🏽‍🎨')
  assert.equal(rows[1].after, '！')
  assert.equal(rows[2].kind, 'gap')
  assert.deepEqual(input, before)
})

test('a multiline addition is never paired with a different paragraph', () => {
  const rows = changesInContext([
    { kind: 'del', text: '晚钟响' },
    { kind: 'add', text: '风铃响' },
    { kind: 'add', text: '云散了' }
  ])
  assert.deepEqual(
    rows.map((row) => row.text),
    ['晚钟响', '风铃响', '云散了']
  )
})
