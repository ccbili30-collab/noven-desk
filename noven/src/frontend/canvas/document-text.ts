/** 原件保留文首标记和每一处换行，两个编辑视图都只接收单字符换行。 */

/**
 * @param value 原件或未保存草稿。
 * @returns 去掉文首标记并统一为浏览器换行的编辑文字。
 */
export function editorText(value: string): string {
  return value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/**
 * @param value 含原始换行的文件文字。
 * @param caret 编辑器光标位置，未知时省略。
 * @returns 计入文首标记和双字符换行的原件位置。
 */
export function fileOffset(value: string, caret: number | undefined) {
  if (caret === undefined) return
  let position = caret + Number(value.startsWith('\uFEFF'))
  if (!value.includes('\r\n')) return position
  for (let i = value.indexOf('\r\n'); i >= 0 && i < position; i = value.indexOf('\r\n', i + 2)) position++
  return position
}

/**
 * @param before 修改前的文字。
 * @param after 修改后的文字。
 * @param caret 插入点用于区分相同的连续文字或空行。
 * @returns 两端相同文字之间的改动。
 */
export function replacement(before: string, after: string, caret = after.length) {
  let start = 0
  const growth = Math.max(0, after.length - before.length)
  const limit = Math.min(before.length, after.length, caret - growth)
  // Compare the common case of typing or deleting next to a known caret in native code.
  const removed = limit + Math.max(0, before.length - after.length)
  if (limit >= 0 && before.startsWith(after.slice(0, limit)) && before.endsWith(after.slice(limit + growth))) {
    return { start: limit, removed: before.slice(limit, removed), inserted: after.slice(limit, limit + growth) }
  }
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let left = before.length, right = after.length
  while (left > start && right > start && before.charCodeAt(left - 1) === after.charCodeAt(right - 1)) {
    left--
    right--
  }
  return { start, removed: before.slice(start, left), inserted: after.slice(start, right) }
}

function breaks(value: string) {
  let count = 0
  for (let i = value.indexOf('\n'); i !== -1; i = value.indexOf('\n', i + 1)) count++
  return count
}

/**
 * @param original Exact bytes of the preceding draft, including unsaved edits.
 * @param value Text from the editor.
 * @param caret End of the replacement, when known. Disambiguates adjacent blank lines.
 * @returns File text with untouched line endings preserved. A new line follows its neighbours.
 */
export function fileText(original: string, value: string, caret?: number) {
  const bom = original.startsWith('\uFEFF') ? '\uFEFF' : ''
  if (!original.includes('\r')) return bom + value
  if (!original.includes('\n')) return bom + value.replace(/\n/g, '\r')
  if (!/\r(?!\n)|(?<!\r)\n/.test(original)) return bom + value.replace(/\n/g, '\r\n')
  const ends = original.match(/\r\n?|\n/g) ?? []

  const previous = editorText(original)
  const { start, removed, inserted } = replacement(previous, value, caret)
  const at = breaks(previous.slice(0, start))
  const oldCount = breaks(removed), newCount = breaks(inserted)
  const nearby = ends[at] ?? ends.at(-1) ?? '\n'
  let index = 0, afterReturn = -1
  return bom + value.replace(/\n/g, (_, offset: number) => {
    const i = index++
    let end = nearby
    if (i < at + Math.min(oldCount, newCount)) end = ends[i] ?? nearby
    else if (i >= at + newCount) end = ends[i - newCount + oldCount] ?? nearby
    // 删除两行间的文字后，单独的回车和换行若直接相邻，会被下次打开读成一行。
    if (offset === afterReturn && end === '\n') end = '\r\n'
    afterReturn = end === '\r' ? offset + 1 : -1
    return end
  })
}
