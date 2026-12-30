import assert from 'node:assert/strict'

/** Open through the same chooser as the user, with the project picker supplied by the fixture. */
export async function openFolderFromDesk(studio) {
  const door=studio.locator('.nv-quick-open')
  if(await door.isVisible())return door.click()
  await studio.locator('.nv-side [data-action=addWorld]').click()
  const choice=studio.locator('.nv-world-form [data-make=open]')
  await choice.click()
}

export async function inspectTree(studio,project) {
  const row=studio.locator('.nv-work-threads section[data-here=true][data-own-tree]')
  await row.filter({hasText:project}).waitFor()
  const button=row.locator('.nv-project-row .nv-stree-fold')
  if(await button.getAttribute('aria-expanded')==='false')await button.click()
  assert.equal(await button.getAttribute('aria-expanded'),'true')
}
