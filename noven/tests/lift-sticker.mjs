import assert from 'node:assert/strict'

/** The pointer exits the embedded workspace, crosses the window and returns to a free cell. */
export async function liftSticker(page,tile,{x,y},zone='canvas-grid'){
  const head=await tile.locator('.st-head').boundingBox()
  await page.mouse.move(head.x+head.width/2,head.y+head.height/2)
  await page.mouse.down()
  await page.mouse.move(202,365,{steps:22})
  await page.locator('.nv-air-sticker.is-airborne').waitFor()
  await page.mouse.move(x,y,{steps:21})
  await page.locator('.nv-drop-label[data-zone="'+zone+'"]').waitFor()
  await page.mouse.up()
  await page.locator('.nv-air-sticker.is-airborne').waitFor({state:'hidden'})
}
export async function assertOnPoint(page,tile,{x,y}){
  await tile.waitFor()
  await page.waitForTimeout(510)
  const rect=await tile.boundingBox()
  assert.ok(rect.x<=x &&x<=rect.x+rect.width&&rect.y<=y&&y<=rect.y+rect.height,JSON.stringify({x,y,rect}))
}
