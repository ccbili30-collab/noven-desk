/** Document history owns undo across two views. All expected values are exact file contents. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { editorText, fileText } from '../src/frontend/canvas/document-text.ts'
import { DocumentHistory } from '../src/frontend/canvas/document-history.ts'

const mixed = '\uFEFF# 湖畔\r\n\n湖面很静。\r暮色。\r\n'
const input = (caret, type = 'insertText') => ({ caret, input: type })

test('只改字时保留每一处换行、文首标记和文末空行', () => {
  for (const raw of [mixed, mixed + '\n\r\n', '山\r海', '\uFEFF# 序\r\n\r\n河\n', '湖畔\n', '\r\n', '湖畔']) {
    assert.equal(fileText(raw, editorText(raw)), raw)
    assert.equal(fileText(raw, '新' + editorText(raw)), raw.replace(/^(\uFEFF?)/, '$1新'))
    assert.equal(fileText(raw, editorText(raw) + '。'), raw + '。')
  }
})

test('长时间写作后无论切换还是原生撤销，到原稿就停住', () => {
  const h = new DocumentHistory(mixed)
  const original = editorText(mixed)
  for (let i = 1; i <= 130; i++) h.edit(original + '字'.repeat(i), { group: {} })
  for (let i = 129; i >= 30; i--) h.edit(original + '字'.repeat(i), { group: {}, action: 'undo' })
  for (let i = 29; i >= 0; i--) assert.equal(h.move('undo')?.text, mixed + '字'.repeat(i))
  assert.equal(h.move('undo'), undefined)
  assert.equal(h.text, mixed)
  assert.equal(h.move('redo')?.text, mixed + '字')
})

test('同一次排版撤销合并的输入不会重新登记为改动', () => {
  const h = new DocumentHistory(mixed)
  const original = editorText(mixed)
  h.edit(original + '中', { group: {} })
  h.edit(original + '中文', { group: {} })
  h.edit(original, { group: {}, action: 'undo' })
  assert.equal(h.move('undo'), undefined)
  assert.equal(h.text, mixed)
  assert.equal(h.move('redo')?.text, mixed + '中文')
})

test('排版里相同的连续段落，删掉哪一段就还原哪一段的换行', () => {
  const text = '# 标题\r\n\n甲\r\n\r\n甲\n\n乙\r\n'
  const once = '# 标题\n\n甲\n\n乙\n'
  const h = new DocumentHistory(text)
  const first = h.edit(once, {group: {}, caret: 6})
  assert.equal(first, '# 标题\r\n\n甲\n\n乙\r\n')
  assert.equal(h.move('undo')?.text, text)
  const second = h.edit(once, {group: {}, caret: 9})
  assert.equal(second, '# 标题\r\n\n甲\r\n\r\n乙\r\n')
})

test('重复文字和空行按真正的输入位置分组并还原光标', () => {
  const h = new DocumentHistory('甲甲')
  h.edit('甲甲甲', input(1), 10)
  h.edit('甲乙甲甲', input(2), 40)
  assert.deepEqual(h.move('undo'), { text: '甲甲', caret: 0 })
  assert.deepEqual(h.move('redo'), { text: '甲乙甲甲', caret: 2 })
  const blank = new DocumentHistory('\uFEFF甲\r\n\r\n乙')
  blank.edit('甲\n\n\n乙', input(2, 'insertLineBreak'))
  assert.deepEqual(blank.move('undo'), { text: '\uFEFF甲\r\n\r\n乙', caret: 1 })
  assert.deepEqual(blank.move('redo'), { text: '\uFEFF甲\r\n\r\n\r\n乙', caret: 2 })
})

test('在连着的空行里删除和插入时，按插入点分辨改的是哪一行', () => {
  const raw = '前\r\n\n中\r\n后'
  assert.equal(fileText(raw, '前\n中\n后', 1), '前\n中\r\n后')
  assert.equal(fileText(raw, '前\n中\n后', 2), '前\r\n中\r\n后')
  assert.equal(fileText(raw, '前\n\n\n中\n后', 3), '前\r\n\n\n中\r\n后')
  assert.equal(fileText(raw, '前\n\n中\n新行\n后'), '前\r\n\n中\r\n新行\r\n后')
})

test('删去文字后相遇的两处换行也不能合并成一行', () => {
  const ends = ['\n', '\r', '\r\n']
  for (const a of ends) for (const b of ends) for (const c of ends) {
    const raw = '前' + a + '中' + b + '后' + c + '末'
    const before = editorText(raw)
    for (let i = 0; i <= before.length; i++) for (let j = i; j <= before.length; j++) {
      for (const inserted of ['', '插', '\n', '\n\n', '东\n西', '\n春\n']) {
        const text = before.slice(0, i) + inserted + before.slice(j)
        assert.equal(editorText(fileText(raw, text, i + inserted.length)), text)
      }
    }
  }
})

test('撤回删除后换行原样恢复，阅读和原文里的步骤按顺序重做', () => {
  const history = new DocumentHistory(mixed)
  const group = {}
  const one = mixed.replace('湖畔', '湖畔的早晨')
  history.edit(editorText(one), { group })
  history.split()
  const two = history.edit('桥上', input(2, 'insertFromPaste'))
  assert.equal(two, '\uFEFF桥上')
  assert.equal(history.move('undo').text, one)
  assert.equal(history.move('undo').text, mixed)
  assert.equal(history.move('undo'), undefined)
  assert.equal(history.move('redo').text, one)
  assert.equal(history.move('redo').text, two)
  assert.equal(history.move('redo'), undefined)
})

test('连续键入可以一次撤销，切换、移动光标和新的输入分开计，重做只跟随当前修改', () => {
  const h = new DocumentHistory('天地')
  h.edit('天与地', input(2), 10)
  h.edit('天与大地', input(3), 20)
  h.edit('天与大地。', input(5), 50)
  assert.deepEqual(h.move('undo'), { text: '天与大地', caret: 4 })
  assert.deepEqual(h.move('undo'), { text: '天地', caret: 1 })
  h.move('redo')
  h.split()
  h.edit('天与大海地', input(4), 60)
  assert.equal(h.move('redo'), undefined)
  assert.equal(h.move('undo').text, '天与大地')
  h.edit('天与地', input(2, 'deleteContentBackward'), 100)
  h.edit('天地', input(1, 'deleteContentBackward'), 110)
  assert.equal(h.move('undo').text, '天与大地')
})
