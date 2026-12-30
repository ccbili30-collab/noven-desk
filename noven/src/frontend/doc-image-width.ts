/** 文稿在实际插图的标题里用 "w=45%" 记录占正文宽度的整数百分比。 */

function clampPercent(value: number): number {
  return Math.min(100, Math.max(10, Math.round(value)))
}

/**
 * @param title - 文稿解析器给出的图片标题
 * @returns 插图的正文占比，普通标题和未设置宽度的图片不带比例
 */
export function imageWidthPercent(title: string): number | undefined {
  const match = /^w=(\d{1,3})%$/.exec(title.trim())
  return match ? clampPercent(Number(match[1])) : undefined
}

/**
 * @param url - 原始图片地址，可能带成对的括号
 * @param percent - 插图的正文占比
 * @returns 供文稿导出使用的完整图片地址与可选宽度
 */
export function imageDestination(url: string, percent: number | undefined): string {
  return percent === undefined ? url : url + ' "w=' + clampPercent(percent) + '%"'
}

/**
 * 拖动结束时把像素换算为正文占比。文稿保存时直接使用已有占比。
 * @param px - 预览宽度（px）
 * @param contentWidth - 编辑器正文可用宽度（px）
 * @returns 宽度百分比
 */
export function pxToPercent(px: number, contentWidth: number): number {
  if (contentWidth <= 0) return 100
  return clampPercent((px / contentWidth) * 100)
}
