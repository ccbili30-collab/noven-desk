/** Product and showroom must use the same control and illustration families. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = resolve(import.meta.dirname, '..')
const room = 'src/frontend/ui/RoomEntrances.tsx'
const artwork = new Set(['door-room-svg', 'door-spill', 'corner-svg'])
const nativeButton = 'src/controls/Button.tsx'
const nativeIcon = 'src/controls/icons/index.tsx'
const names = (node) =>
  ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : ''
const namedDialogs = new Set(['src/controls/Modal.tsx', 'src/controls/ImageLightbox.tsx'])
const literal = (node) =>
  node && ts.isJsxExpression(node)
    ? literal(node.expression)
    : node && ts.isStringLiteralLike(node)
      ? node.text
      : undefined
const prop = (node, key) => node.attributes?.properties.find((p) => p.name?.text === key)?.initializer

// Count possible simultaneous actions. Text wrappers do not start a new row,
// while sibling block containers each own their row. Branches are exclusive.
function rowSize(node, bar = false) {
  if (
    !node ||
    ts.isJsxText(node) ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  )
    return 0
  if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) return rowSize(node.expression, bar)
  if (ts.isConditionalExpression(node)) return Math.max(rowSize(node.whenTrue, bar), rowSize(node.whenFalse, bar))
  if (ts.isBinaryExpression(node)) {
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return rowSize(node.right, bar)
    if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind))
      return Math.max(rowSize(node.left, bar), rowSize(node.right, bar))
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.reduce((n, el) => n + rowSize(el, bar), 0)
  if (ts.isJsxFragment(node)) return childrenSize(node, bar)
  const tag = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : undefined
  if (tag) {
    const name = names(tag.tagName)
    if (name === 'ActionButton' || (name === 'Button' && prop(tag, 'icon'))) return 1
    if (name === 'Menu') return rowSize(prop(tag, 'anchor'), bar)
    if (ts.isJsxElement(node) && ['span', 'Tooltip', 'Fragment'].includes(name)) return childrenSize(node, bar)
  }
  return bar ? 1 : 0
}
function childrenSize(node, bar) {
  return node.children.reduce((total, node) => total + rowSize(node, bar), 0)
}
// Only isolated pictograms used as artwork, never ordinary prose, keyboard notation or the contents of a document.
const privateMark = /(?:^|>)\s*[↗✦⤴⟳↔↕⨯▶■✕☰✓✎✗]\s*(?:<|$)/u
const rawControl =
  /<(?:button|dialog)\b|<input\b[^>]*\btype\s*=\s*["']?(?:button|submit|reset|image)\b|<[a-z][^<>]*\srole\s*=\s*["']?(?:button|dialog|alertdialog)\b/i

export function checkView(path, source) {
  const issues = []
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false)
  function issue(node, message) {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
    issues.push(`${path}:${line + 1} · ${message}`)
  }
  const shapes = new Set()
  function checkRole(role, node) {
    if (role === 'button') issue(node, '请使用共用按钮')
    if ((role === 'dialog' || role === 'alertdialog') && !namedDialogs.has(path)) issue(node, '请使用共用对话框')
  }
  function inline(tag, node) {
    const allowed = path === nativeButton || path === 'src/frontend/ui/native-action.ts'
    if (
      (tag === 'button' && !allowed) ||
      (tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(literal(prop(node, 'type'))))
    )
      issue(node, '请使用共用按钮')
    if (tag === 'dialog') issue(node, '请使用共用对话框')
    checkRole(literal(prop(node, 'role')), node)
    const style = prop(node, 'style')
    if (style && checkStyles(path, style.getText(file)).length) issue(style, '行内样式请引用共用颜色和动效')
    if (tag === 'svg' && path !== nativeIcon) {
      const cls = prop(node, 'className')
      if (path !== room || !cls || !ts.isStringLiteral(cls) || !artwork.has(cls.text) || shapes.has(cls.text))
        issue(node, '图标请从共用图标库取用')
      else shapes.add(cls.text)
    }
  }
  function visit(node) {
    if (
      (ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) &&
      privateMark.test(node.text)
    )
      issue(node, '独立图形请从共用图标库取用')
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      inline(names(node.tagName), node)
    } else if (ts.isJsxElement(node)) {
      const tag = names(node.openingElement.tagName)
      if (childrenSize(node, tag === 'ActionBar') > 3) issue(node, '同排功能图标最多三个，其他移入菜单')
    } else if (ts.isCallExpression(node)) {
      const fn = names(node.expression)
      if (fn === 'setAttribute' && literal(node.arguments[0]) === 'role')
        checkRole(literal(node.arguments[1]), node)
      const arg = node.arguments[fn === 'createElementNS' ? 1 : 0]
      if ((fn === 'createElement' || fn === 'createElementNS') && arg && ts.isStringLiteralLike(arg))
        inline(arg.text.toLowerCase(), node)
    } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      if (rawControl.test(node.text) || (/<svg\b/i.test(node.text) && path !== 'src/controls/icons/markup.ts'))
        issue(node, '请勿在字符串中另画控件')
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return issues
}

export function checkStyles(path, source) {
  const issues = []
  const css = source.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
  for (const [i, line] of css.split('\n').entries()) {
    if (/#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})\b|\b(?:rgba?|hsla?|oklch)\(/i.test(line))
      issues.push(`${path}:${i + 1} · 颜色应引用中央定义`)
    if (/cubic-bezier\s*\(|(?:^|[^\w-])(?:\d*\.)?\d+(?:ms|s)\b/.test(line))
      issues.push(`${path}:${i + 1} · 过渡时间与曲线应引用中央定义`)
  }
  return issues
}

// Only drawings with a non-control purpose may remain in the embedded document.
const drawing = {
  'spatial-canvas.html': '<svg xmlns="http://www.w3.org/2000/svg" width="${step}"',
  'spatial-widgets.js': '<svg class="hs-svg" viewBox="0 0 180 160"',
  'spatial-swarm.js': '<svg viewBox="0 0 24 24" fill="none">',
}
export function checkDesk(file, source) {
  const path = 'assets/' + file
  const issues = []
  let code = source.replace(drawing[file] ?? '', '')
  if (file === 'spatial-widgets.js')
    code = code.replace(
      '<section class="fd-drawer" role="dialog" aria-labelledby="fd-title" aria-modal="true">',
      '',
    )
  if (/<svg\b/i.test(code) || privateMark.test(code)) issues.push(`${path} · 画布操作图形应调用同一图标库`)
  if (
    rawControl.test(code) ||
    /\bcreateElement(?:NS\s*\([^,]+,|\s*\()\s*['"`](?:button|dialog|svg)['"`]|\.setAttribute\(\s*['"]role['"]\s*,\s*['"](?:button|dialog|alertdialog)['"]/i.test(
      code,
    )
  )
    issues.push(`${path} · 画布请通过共用控件创建按钮和对话框`)
  return [...issues, ...checkStyles(path, source.replace(/^\s*\/\/[^\n]*/gm, ''))]
}

export function verifyControls() {
  const issues = []
  let views = 0,
    styles = 0
  for (const dir of ['src', 'showroom', 'assets']) {
    const paths = readdirSync(join(root, dir), { recursive: dir !== 'assets' })
    for (const name of paths) {
      const path = dir + '/' + name.replaceAll('\\', '/')
      const read = () => readFileSync(join(root, path), 'utf8')
      if (
        /\.tsx$/.test(path) ||
        /^(?:src\/(?:frontend|controls|workbench\/client)|showroom)\/.*\.ts$/.test(path)
      ) {
        issues.push(...checkView(path, read()))
        views++
      }
      if (/^assets\/spatial-.*\.(html|js)$/.test(path)) {
        issues.push(...checkDesk(name, read()))
        views++
        styles++
      }
      if (
        /\.css$|^src\/frontend\/(?:styles\/.*|motion\/spatial-motion)\.ts$/.test(path) &&
        ![
          'src/controls/styles/design-platform.css',
          'src/controls/styles/base.css',
          'src/frontend/styles/tokens.ts',
        ].includes(path)
      ) {
        issues.push(...checkStyles(path, read()))
        styles++
      }
    }
  }
  return { issues, views, styles }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { issues, views, styles } = verifyControls()
  if (issues.length) {
    console.error(issues.join('\n'))
    process.exitCode = 1
  } else console.log(`共用控件检查通过 · ${views} 份界面源码 · ${styles} 份样式`)
}
