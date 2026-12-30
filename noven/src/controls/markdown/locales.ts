const zh = { code: '代码', copy: '复制代码', copied: '已复制', failed: '复制失败', image: '图片', table: '表格' }
const en: Record<keyof typeof zh, string> = {
  code: 'Code',
  copy: 'Copy code',
  copied: 'Copied',
  failed: 'Copy failed',
  image: 'Image',
  table: 'Table',
}
export const textLabels = document.documentElement.lang.startsWith('zh') ? zh : en
