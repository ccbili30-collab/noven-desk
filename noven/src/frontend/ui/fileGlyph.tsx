import { glyph } from './primitives.tsx'
import { entryRole } from 'noven-ledger/workspace-board'
import { fileIconName } from './file-symbol.ts'

export { fileIconName }

export function fileGlyphFor(path: string, size = 16) {
  return glyph(fileIconName(path), size)
}

const silentExtension =
  /\.(md|markdown|mdx|txt|html|htm|pdf|png|jpe?g|gif|svg|webp|avif|mp4|webm|mov|mp3|wav|ogg|m4a|flac|json|ya?ml|csv)$/i

export function splitFileTitle(text: string, file: boolean) {
  const extension = file && text.match(entryRole(text) === 'action' ? /\.([a-z0-9]+)$/i : silentExtension)
  if (!extension || text.length <= extension[0].length) return { label: text, ext: '' }
  return { label: text.slice(0, -extension[0].length), ext: extension[1]!.toLowerCase() }
}

/** [设计意图] 不显示多余后缀，但不能靠图标猜两份同名作品。缩略图和抽屉都按
 * 整个文件夹判断，连没有在前四格露面的另一份也计入。只改变显示，不重命名。 */
export function folderCaptions(rows: readonly { title: string; dir?: boolean }[]) {
  const key = (name: string) => name.normalize('NFC').toLowerCase()
  const titles = new Set(rows.map((row) => key(row.title)))
  const count = new Map<string, number>()
  const labels = rows.map((row) => {
    const { label } = splitFileTitle(row.title, !row.dir)
    count.set(key(label), (count.get(key(label)) ?? 0) + 1)
    return label
  })
  return labels.map((label, i) =>
    count.get(key(label)) === 1 && !titles.has(key(label)) ? label : rows[i]!.title,
  )
}
