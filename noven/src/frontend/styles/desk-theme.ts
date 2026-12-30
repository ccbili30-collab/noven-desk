import { workLightCSS } from './work-light.ts'
import { motionVariables } from '../../controls/motion/timing.ts'

/**
 * [设计意图] 第一帧、切主题和更换强调色都取同一组已计算的值。
 * 只传递样式，画布自己的排版和内容不随换肤重新创建。
 * 控件尺寸来自共用按钮样式。嵌入文档不能获得宿主的资源地址、项目或会话状态。
 */
const surface = [
  'bg-hall-color',
  'bg-hall-image',
  'bg-hall-size',
  'bg-hall-pos',
  'canvas',
  'desk',
  'surface',
  'pane',
  'primary-text',
  'secondary-text',
  'inverse-text',
  'font-sans',
  'font-display',
  'font-quote',
  'accent-ink',
  'on-accent',
  'hover',
  'danger-soft',
  'warn',
  'divider',
  'accent',
  'accent-deep',
  'accent-soft',
  'danger',
  'space-1',
  'space-2',
  'space-3',
  'radius-sm',
  'radius-md',
  'radius-lg',
  'radius-xl',
  'shadow-1',
  'shadow-sticker',
  'shadow-lift',
  'shadow-pill',
  'photo-paper',
  'photo-shade',
  'photo-ink',
  'grid-tint',
  'paper-glint',
  'peer-blue',
  'peer-violet',
  'peer-orange',
  'peer-pink',
  'peer-gold',
].map((name) => '--nv-' + name)
const keys = [...surface, ...Object.keys(motionVariables)]

export function readDeskTheme() {
  const css = getComputedStyle(document.body)
  const tokens: Record<string, string> = {}
  for (const key of keys) {
    const value = css.getPropertyValue(key).trim()
    if (value) tokens[key] = value
  }
  return { tokens, dark: document.body.hasAttribute('data-ds-dark-theme') }
}

export function paintDeskTheme(doc: Document, pack = readDeskTheme()) {
  if(!doc.getElementById('nv-work-light')){
    const style=doc.createElement('style')
    style.id='nv-work-light'
    style.textContent=workLightCSS
    doc.head.append(style)
  }
  const root = doc.documentElement
  for (const name of keys) {
    const value = pack.tokens[name]
    if (value && root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value)
  }
  root.dataset.theme = pack.dark ? 'dark' : 'light'
}
