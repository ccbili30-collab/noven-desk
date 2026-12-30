import assert from 'node:assert/strict'

/** Compare both edges in one layout pass on every frame, including the last.
 * Two independent browser requests can sample different moments of a transition. */
export async function assertAligned(page, { container, from, to, edge='right', tolerance, hidden }) {
  const frames = await page.evaluate(async ({ container, from, to, edge, hidden }) => {
    const root=document.querySelector(container)
    const a=document.querySelector(from)
    const b=document.querySelector(to)
    const samples=[]
    for (let i=0;i<120;i++) {
      const running=root.getAnimations().some(animation=>animation.playState==='running')
      samples.push({
        first:a.getBoundingClientRect().right, second:b.getBoundingClientRect()[edge],
        covered:!hidden || getComputedStyle(document.querySelector(hidden)).visibility==='hidden',
        running,
      })
      if (i>0 && !running) break
      await new Promise(resolve=>requestAnimationFrame(resolve))
    }
    return samples
  },{container,from,to,edge,hidden})
  assert.equal(frames.at(-1).running,false,'motion must settle')
  for(const [index,frame] of frames.entries()){
    assert.ok(Math.abs(frame.first-frame.second)<tolerance, from+' and '+to+' frame '+index+' '+JSON.stringify(frame))
    assert.ok(frame.covered,'unintended reveal of '+hidden+' on frame '+index)
  }
}
