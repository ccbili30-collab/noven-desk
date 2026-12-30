// The provider is offline. The app creates the folders, rooms and drafts in its temporary profile.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function exerciseAssistants(page, studio, support, stage) {
  const button = (at, name) => at.getByRole('button', { name, exact: true }).first()
  const field = page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  const place = page.locator('[data-studio-bar] [data-assistant-location]')
  const status = page.locator('[data-studio-status] [data-assistant-location]')
  const section = studio.locator('[data-slot=assistants] .nv-split')
  const save = async (name) => {
    if (process.env.NOVEN_CAPTURE_DIR)
      await page.screenshot({
        path: join(process.env.NOVEN_CAPTURE_DIR, name + '.png'),
        scale: 'css'
      })
  }
  async function draft(text) {
    await field.click()
    await page.keyboard.insertText(text)
    await field.getByText(text, { exact: true }).waitFor()
    await delay(260)
  }
  async function at(name, hasProject = true) {
    await place.getByText(name, { exact: true }).waitFor()
    await status.getByText(name, { exact: true }).waitFor()
    await place.click()
    const detail = page
      .getByRole('dialog')
      .filter({ hasText: /管理助手|管理成员/ })
      .first()
    if (hasProject) await detail.getByText('画布 · 夏日来信', { exact: true }).waitFor()
    else assert.equal(await detail.getByText(/画布 ·/).count(), 0)
    const path = await detail.locator('.select-text').first().innerText()
    assert(path.startsWith(join(support, 'bots') + '/'), path)
    await page.keyboard.press('Escape')
    await detail.waitFor({ state: 'hidden' })
    return path
  }
  async function bot(name, purpose, first = false) {
    if (first) await button(studio, '新建助手').click()
    else {
      await studio.locator('[data-action=addBot]').click()
      await button(section, '管理助手').waitFor()
      await button(section, '新建助手').click()
    }
    const dialog = page.getByRole('dialog').filter({ hasText: '新建常驻助手' })
    await dialog.getByPlaceholder('名称').fill(name)
    await dialog.locator('textarea').fill(purpose)
    if (name === '校对员') await save('新建校对员')
    await dialog.getByRole('button', { name: /^创建/ }).last().click()
    return at(name, !first)
  }
  const open = async (name) => {
    await button(studio, name).click()
    return at(name)
  }
  if (stage === 'retained') {
    await open('编辑室')
    await field.getByText('小组讨论草稿').waitFor()
    await open('校对员')
    await field.getByText('给校对员的留言').waitFor()
    await open('编辑室')
    await field.getByText('小组讨论草稿').waitFor()
    await button(page, '发送').click()
    await status.getByText('正在处理…').waitFor()
    const row = studio.locator('.nv-shelf-place').filter({ hasText: '编辑室' })
    await row.getByText('进行中', { exact: true }).waitFor()
    await save('群内收信')
    await page.getByText('七月的收件人在灯塔以东。').first().waitFor()
    await row.locator('.nv-work-signal').waitFor({ state: 'hidden' })
    await place.click()
    await button(page, '管理成员').click()
    const members = page.getByRole('dialog').filter({ hasText: '管理成员' }).last()
    const title = members.locator('input').first()
    await title.fill('手稿组')
    await title.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await delay(230)
    assert(await title.isVisible())
    await save('管理群组')
    await button(members, '保存').click()
    await place.getByText('手稿组', { exact: true }).waitFor()
    await studio.locator('.nv-side-foot [data-action=settings]').click()
    const settings = page.locator('[data-settings-sidebar]')
    await button(settings, '常驻助手').click()
    const toggle = page.getByRole('switch', { name: '启用常驻助手' }).first()
    await toggle.click()
    await place.waitFor({ state: 'hidden' })
    await studio
      .locator('.nv-shelf-place')
      .filter({ hasText: '手稿组' })
      .waitFor({ state: 'detached' })
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    await button(settings, '回到画布').click()
    await field.getByText('项目中的半句话').waitFor()
    assert.equal(await studio.locator('.nv-shelf-place').filter({ hasText: '手稿组' }).count(), 0)
    console.log('重开后从各自的目录恢复助手和群组，群聊回信后可改名，关闭助手返回项目草稿')
    return
  }
  const proof = await bot('校对员', '帮我检查错别字', true)
  await draft('给校对员的留言')
  await save('未建项目时的助手')
  await studio.locator('[data-action=addWorld]').click()
  await studio.locator('[data-make=create]').first().click()
  const name = studio.locator('.nv-found-name input[name=title]').first()
  await name.fill('夏日来信')
  await name.press('Enter')
  await studio
    .locator('[data-project][data-here=true]')
    .filter({ hasText: '夏日来信' })
    .first()
    .waitFor()
  await draft('项目中的半句话')
  const art = await bot('插画师', '准备一张夏日插画')
  await studio.locator('[data-action=addBot]').click()
  await button(section, '新建群组').click()
  const group = page.getByRole('dialog').filter({ hasText: '新建群组' })
  await group.locator('input').first().fill('编辑室')
  await group.getByText('校对员', { exact: true }).first().click()
  assert(await button(group, '创建').isDisabled())
  await group.getByText('插画师', { exact: true }).first().click()
  await save('校对员和插画师')
  await button(group, '创建').click()
  const groupHome = await at('编辑室')
  assert.equal(new Set([proof, art, groupHome]).size, 3)
  await draft('小组讨论草稿')
  const mode = studio.locator('.nv-work-modes:visible').first()
  await mode.click()
  await page.locator('[data-studio-perspective=agent]').waitFor()
  await field.getByText('小组讨论草稿').waitFor()
  await delay(530)
  await save('群组与项目画布')
  await button(page, '回到画布').click()
  await field.getByText('项目中的半句话').waitFor()
  assert.equal(await open('校对员'), proof)
  await field.getByText('给校对员的留言').waitFor()
  assert.equal(await open('编辑室'), groupHome)
  await field.getByText('小组讨论草稿').waitFor()
  console.log('项目、两位常驻助手和群组都有明确归属，换位不串草稿')
}
