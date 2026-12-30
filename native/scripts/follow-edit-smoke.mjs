import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

/** 在画布上对照每次文字变化和原件，检查同一段文字从阅读到修改时是否跳位。 */
export async function checkEdit({ body, file, initial, multiline, blank, waitPhase, save }) {
  const field = body.locator('textarea')
  const original = await field.inputValue()
  assert.equal(original, initial)
  assert.notEqual(original, readFileSync(file, 'utf8'))
  const location = await body.locator('.nv-source-ink mark').evaluate((mark) => {
    const range = new Range()
    const index = mark.textContent.indexOf('项目')
    range.setStart(mark.firstChild, index)
    range.setEnd(mark.firstChild, index + 2)
    return range.getBoundingClientRect().top
  })
  assert.equal(await field.getAttribute('readonly'), '')
  await waitPhase('select')
  if (multiline) {
    const mark = body.locator('.nv-source-ink mark')
    const origin = () =>
      mark.evaluate((el) => {
        const r = el.getClientRects()[0]
        return [r.x, r.y]
      })
    const before = await origin()
    assert.match(await mark.textContent(), /新建项目.*\n.*项目名称/)
    const fade = async (phase) => {
      await waitPhase(phase)
      assert.equal(await mark.evaluate((el) => el.getAnimations().length), 1)
    }
    await fade('fade-out')
    assert.equal(await field.inputValue(), original)
    await fade('fade-in')
    assert.match(await mark.textContent(), /新建作品.*\n.*作品名称.*\n.*给作品起个名字/)
    const result = readFileSync(file, 'utf8')
    const stage = await field.inputValue()
    assert.equal(stage, blank ? result.replace("创建方式',\n\n", "创建方式',\n") : result)
    await waitPhase('changed')
    const after = await origin()
    console.log('两行替换成三行，原地淡出淡入', before, after)
    assert(Math.abs(before[0] - after[0]) < 2 && Math.abs(before[1] - after[1]) < 2)
    assert(Math.abs(before[1] - location) < 2)
    if (blank) {
      await waitPhase('select')
      assert.equal(await mark.textContent(), '')
      assert.equal(await field.inputValue(), stage)
      const at = await origin()
      await fade('fade-in')
      assert.deepEqual(
        await mark.evaluate((el) =>
          el
            .getAnimations()[0]
            .effect.getKeyframes()
            .map((key) => key.opacity)
        ),
        ['0', '1']
      )
      await waitPhase('changed')
      assert.deepEqual(await origin(), at)
      assert.equal(await field.inputValue(), result)
      assert.match(result, /创建方式',\n\n.*直接新建/)
      console.log('相邻改动先后呈现，空行只淡入插入点', at)
      await save('17-单独空行')
    }
  } else {
    const line = original.split('\n').findIndex(text => text.includes("'me.project.dialog.title':"))
    assert(line > 0)
    const spelling = await body.evaluateHandle((panel, row) => {
      const states = []
      const observer = new MutationObserver(() => {
        const phase = panel.dataset.phase
        if (phase === 'erase' || phase === 'type') {
          const label = panel.querySelector('textarea').value.split('\n')[row].split("'")[3]
          if (states.at(-1) !== label) states.push(label)
        }
      })
      observer.observe(panel, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-phase']
      })
      return { observer, states }
    },line)
    await delay(600)
    const tip = body.locator('.nv-source-ink mark')
    assert.equal(await tip.innerText(), '项目')
    const atText = () =>
      tip.evaluate((mark) => {
        const range = new Range()
        const target = mark.textContent ? mark.firstChild : mark.nextSibling
        range.setStart(target, 0)
        range.setEnd(target, 1)
        const b = range.getBoundingClientRect()
        return { x: b.x, y: b.y }
      })
    const before = await atText()
    await save('05-选字')
    await waitPhase('changed')
    const labels = await spelling.evaluate(({ observer, states }) => {
      observer.disconnect()
      return states
    })
    await spelling.dispose()
    assert.deepEqual(labels, ['新建项', '新建', '新建作', '新建作品'])
    console.log('第',line+1,'行逐字变化', labels)
    await delay(470)
    const after = await atText()
    console.log('实测文字位置', location, before, after)
    assert(Math.abs(before.y - after.y) < 2 && Math.abs(before.x - after.x) < 2)
    assert(Math.abs(before.y - location) < 2, '读到的字应在原处选中')
    assert.equal(
      await field.inputValue(),
      original.replace(
        "'me.project.dialog.title': '新建项目'",
        "'me.project.dialog.title': '新建作品'"
      )
    )
    assert.equal(await field.inputValue(), readFileSync(file, 'utf8'))
    console.log('选中“项目”后在原行修改', before, after)
  }
  await save('06-修改')
}
