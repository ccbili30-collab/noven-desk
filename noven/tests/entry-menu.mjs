import assert from 'node:assert/strict'

/** Follow a real menu page, exercising its back path when a second command is checked. */
export async function entryAction(page, section, name) {
  const menu=page.getByRole('menu')
  const item=label=>menu.getByRole('menuitem',{name:label,exact:true})
  await menu.waitFor()
  const count=await menu.getByRole('menuitem').count()
  assert.ok(count<=8, 'entry menu stays short ('+count+')')
  if(!await item(name).count()) await item(section).click()
  await item(name).waitFor()
  return item(name)
}
