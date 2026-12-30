import {entryAction} from './entry-menu.mjs'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Both orders occur in real input methods. A closing Enter must leave the field editable. */
export async function confirmCandidate(field) {
  const value = await field.inputValue()
  const active = async () => {
    assert.ok(await field.isEditable(), 'candidate selection must not start a submission')
    assert.equal(await field.inputValue(), value)
    assert.ok(await field.evaluate(el => el === el.ownerDocument.activeElement))
  }
  await field.dispatchEvent('compositionstart')
  await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 })
  await field.dispatchEvent('compositionend')
  await field.dispatchEvent('keyup', { key: 'Enter' })
  await active()
  await field.dispatchEvent('compositionstart')
  await field.dispatchEvent('compositionend')
  const keyboard = field.page().keyboard
  await keyboard.down('Enter')
  try {
    await active()
    // Holding the candidate key is still one press, even if the OS repeats it.
    await keyboard.down('Enter')
  } finally {
    await keyboard.up('Enter')
  }
  await active()
}

/** Check each tree command against the actual original, including the shared dialog's submit button. */
export async function verifyTreeRenames(page, root, entry, file, folder) {
  const requests = []
  const record = req => {
    if (req.method() !== 'POST' || !req.url().includes('/api/noven-workspace/files?')) return
    const { op, path } = req.postDataJSON()
    if (op === 'rename' || op === 'rename_theme') requests.push([op, path])
  }
  const dialog = page.getByRole('dialog')
  const field = dialog.getByRole('textbox')
  async function edit(path, command, name) {
    const count = requests.length
    await entry(path).locator('.nv-stree-main').click({ button: 'right' })
    await (await entryAction(page,'管理原件',command)).click()
    await field.fill(name)
    await confirmCandidate(field)
    assert.equal(requests.length, count)
  }
  const contents = await readFile(join(root, file), 'utf8')
  const title = async () => JSON.parse(await readFile(join(root, folder, '.noven.json'), 'utf8')).theme.title
  const previous = await title()
  page.on('request', record)
  try {
    await edit(file, '重命名原件', '开篇.md')
    assert.equal(await readFile(join(root, file), 'utf8'), contents)
    assert.ok(!existsSync(join(root, '开篇.md')))
    await field.press('Enter')
    await dialog.waitFor({ state: 'hidden' })
    await entry('开篇.md').waitFor()
    assert.ok(!existsSync(join(root, file)))
    assert.equal(await readFile(join(root, '开篇.md'), 'utf8'), contents)

    await edit(folder, '修改主题显示名', '初夏')
    assert.equal(await title(), previous)
    await dialog.locator('button[type=submit]').click()
    await dialog.waitFor({ state: 'hidden' })
    await page.frameLocator('.nv-sp-frame').locator('.sticker[data-id="dir-' + folder + '"]').filter({ hasText: '初夏' }).waitFor()
    assert.equal(await entry(folder).innerText(), folder)
    assert.equal(await title(), '初夏')
    assert.ok(!existsSync(join(root, '初夏')))
    assert.deepEqual(requests, [['rename', file], ['rename_theme', folder]])
  } finally {
    page.off('request', record)
  }
}
