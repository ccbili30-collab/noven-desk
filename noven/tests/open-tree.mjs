import assert from 'node:assert/strict'

/** Personal tree visibility is independent of its current folder and of following a pointer. */
export async function openTree(page) {
  const fold = page.locator('.nv-project-row .nv-stree-fold')
  await fold.waitFor()
  if (await fold.getAttribute('aria-expanded') === 'false') await fold.click()
  assert.equal(await fold.getAttribute('aria-expanded'), 'true')
}
