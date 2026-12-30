import assert from 'node:assert/strict'
import test from 'node:test'
import { manuscriptWriter } from '../src/frontend/doc-list-style.ts'

test('an edit preserves list markers in quotes and nested lists without changing examples', () => {
  const lines = mark => [
    '# 电台',
    '',
    mark + ' 候船',
    '  ' + mark + ' 捡到风铃',
    '',
    '> ' + mark + ' [x] 鸥鸟',
    '',
    '~~~',
    '* 这里是代码',
    '~~~',
    '',
    '这是 *斜体* 和 **粗体**。'
  ].join('\n')
  for (const mark of ['-', '+', '*']) {
    const write = manuscriptWriter(lines(mark), lines('*'))
    assert.equal(write(lines('*').replace('电台', '今天')), lines(mark).replace('电台', '今天'))
    assert.equal(write('已播完'), '已播完')
    assert.equal(write('* 明天\n* 后天'), mark + ' 明天\n' + mark + ' 后天')
  }
})

test('a single preferred bullet cannot silently normalize unrelated or mixed syntax', () => {
  assert.equal(manuscriptWriter('- 一\n\n* 二', '* 一\n\n* 二'), undefined)
  assert.equal(manuscriptWriter('- 消息！', '* 消息？'), undefined)
  assert.equal(manuscriptWriter('**一**', '一'), undefined)
  assert.equal(manuscriptWriter('~~~\n- 一\n~~~','~~~\n* 一\n~~~'), undefined)
  assert.equal(manuscriptWriter('<!-- 备忘 -->', ''), undefined)
})
