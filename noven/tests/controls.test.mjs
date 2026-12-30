import assert from 'node:assert/strict'
import test from 'node:test'
import { checkView, checkStyles, checkDesk, verifyControls } from '../scripts/verify-controls.mjs'
import { iconMarkup } from '../src/controls/icons/markup.ts'
import { outlines } from '../src/controls/icons/outlines.ts'

test('production surfaces and the inspected examples share their actual controls', () => {
  const { issues, views, styles } = verifyControls()
  assert.deepEqual(issues, [])
  assert.ok(views > 10 && styles > 10)
})

test('new local controls, icon fragments, fourth commands and private motion fail verification', () => {
  const check = (text) => checkView('src/frontend/pages/Another.tsx', text)
  assert.ok(check('export const Case = () => <button type="button"/>').length)
  assert.ok(check('const node = window.document.createElement("button")').length)
  assert.ok(check("const icon = <svg><path d=''/></svg>").length)
  assert.ok(check('const html = "<svg width=16>"').length)
  assert.ok(check('const row=<ActionBar><A/><B/><C/><D/></ActionBar>').length)
  assert.equal(check('const row=<ActionBar><A/>{ok ? <B/> : null}<C/></ActionBar>').length, 0)
  assert.equal(check('const row=<Button onClick={op}>{glyph("more")}</Button>').length, 0)
  assert.ok(checkDesk('spatial-canvas.html', '<button><svg></svg></button>').length)
  assert.deepEqual(checkDesk('spatial-runtime.js', 'const buttonIcon = icon("more")'), [])
  for (const source of [
    'const bad=<div role="button"/>',
    'const bad=<span role={"dialog"}/>',
    "const bad=document.createElement('dialog')",
    'const bad=<input type="button"/>',
    'const bad=<div><ActionButton/><ActionButton/><ActionButton/><span><ActionButton/></span></div>',
    'const bad=<ActionBar><A/><B/><><C/><D/></></ActionBar>',
    'const bad=<div style={{background:"#0f9"}}/>',
    'const bad=<div style={{transition:"all .12s ease"}}/>',
  ])
    assert.ok(check(source).length, source)
  assert.equal(
    check(
      'const ok=<div><ActionButton/>{confirm ? <ActionButton/> : <ActionButton/>}<Menu anchor={<ActionButton/>}/></div>',
    ).length,
    0,
  )
  assert.equal(
    check('const ok=<div><div><ActionButton/><ActionButton/></div><div><ActionButton/><ActionButton/></div></div>')
      .length,
    0,
  )
  for (const source of [
    "const bad=document.createElement('button')",
    "const bad=document.createElementNS(ns, 'svg')",
    'const bad="<button/>"',
    'const bad="<dialog/>"',
    'const bad=`<div role="button">`',
    'style.textContent=".bad{color: #1c4430}"',
  ])
    assert.ok(checkDesk('spatial-new.js', source).length, source)
  assert.equal(checkDesk('spatial-new.js', 'const buttons = el.querySelectorAll("button")').length, 0)
  for (const style of [
    'color:#fff',
    'background:rgb(0 0 0)',
    'transition:all 180ms ease',
    'animation:go .2s cubic-bezier(.1,.2,.3,.4)',
  ]) {
    assert.ok(checkStyles('src/controls/Test.module.css', '.tile {' + style + '}').length, style)
  }
  assert.deepEqual(
    checkStyles(
      'a.css',
      '.tile {color:var(--nv-surface);transition:opacity var(--nv-dur-fast) var(--nv-ease-out)}',
    ),
    [],
  )
})

test('an embedded icon uses only declared geometry, even for an unrecognized file type', () => {
  for (const [id, [weight, ...parts]] of Object.entries(outlines)) {
    const html = iconMarkup(id)
    assert.ok(weight >= 1.25 && weight <= 2)
    assert.ok(parts.length > 0)
    assert.ok(html.includes('viewBox="0 0 16 16"'))
    assert.ok(html.includes('data-icon="' + id + '"'))
    for (const [tag, attrs] of parts) {
      assert.ok(['path', 'circle', 'rect'].includes(tag))
      for (const [key, value] of Object.entries(attrs)) {
        assert.doesNotMatch(key, /^on|^(style|href)$/i)
        assert.doesNotMatch(value, /["<>&]/)
        assert.ok(html.includes('"' + value + '"'))
      }
    }
  }
  assert.equal(iconMarkup('__proto__'), iconMarkup('file'))
  assert.equal(iconMarkup('"><rect>'), iconMarkup('file'))
})

test('a visual command uses the same drawing in a component and a sticker', () => {
  const path = 'src/frontend/new.tsx'
  for (const mark of ['✦', '↗', '⟳', '▶', '☰']) {
    assert.ok(checkView(path, `const row=<Button>${mark}</Button>`).length)
    assert.ok(checkView(path, `const row=<span>{'${mark}'}</span>`).length)
    assert.ok(checkDesk('spatial-new.js', `const html='<span>${mark}</span>'`).length)
  }
  assert.deepEqual(checkView(path, 'const row=<span>{glyph("globe")}</span>'), [])
  assert.deepEqual(checkView(path, 'const row=<span>▶ 视频标题示例</span>'), [])
})
