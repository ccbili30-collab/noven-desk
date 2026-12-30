import type { FileChange } from '../../protocol/studio-work.d.ts'

const clusters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
/** Split a visible character only at complete grapheme boundaries. */
export const graphemes = (text: string) => Array.from(clusters.segment(text), (part) => part.segment)

/** Only emphasize a single unambiguous replacement. Do not pair unrelated additions and deletions. */
export function changesInContext(changes: FileChange['lines']) {
  const lines = changes.map((line) => ({ ...line, before: '', after: '' }))
  while (lines[0]?.kind === 'context' && !lines[0].text.trim()) lines.shift()
  while (lines.at(-1)?.kind === 'context' && !lines.at(-1)?.text.trim()) lines.pop()
  for (let i = 0; i < lines.length - 1; i++) {
    const old = lines[i],
      next = lines[i + 1]
    if (
      old?.kind !== 'del' ||
      next?.kind !== 'add' ||
      lines[i - 1]?.kind === 'del' ||
      lines[i + 2]?.kind === 'add' ||
      Math.max(old.text.length, next.text.length) > 2500
    )
      continue
    const a = graphemes(old.text),
      b = graphemes(next.text)
    const n = Math.min(a.length, b.length)
    let left = 0,
      right = 0
    while (left < n && a[left] === b[left]) left++
    while (right < n - left && a[a.length - right - 1] === b[b.length - right - 1]) right++
    if (!left && !right) continue
    const before = a.slice(0, left).join(''),
      after = a.slice(a.length - right).join('')
    for (const row of [old, next]) {
      row.before = before
      row.after = after
      row.text = row.text.slice(before.length, row.text.length - after.length)
    }
  }
  return lines
}

export type Phrase = ReturnType<typeof changesInContext>[number]
export function amendment(lines: Phrase[]): [Phrase, Phrase] | undefined {
  const parts = lines.filter((l) => l.kind === 'add' || l.kind === 'del')
  const [a, b] = parts
  if (
    parts.length === 2 &&
    a?.kind === 'del' &&
    b?.kind === 'add' &&
    lines.indexOf(a) + 1 === lines.indexOf(b) &&
    a.text.trim() &&
    b.text.trim() &&
    a.text.length + b.text.length <= 64
  )
    return [a, b]
  return undefined
}

const words = new Intl.Segmenter('zh', { granularity: 'word' })

/** The small sticker can show a complete word like 海风 → 晚风. Keep the exact changed
 * characters for the original. Never connect parts of a multi-line change with an arrow. */
export function stickerFragment(changes: FileChange['lines']) {
  const rows = changesInContext(changes)
  const pair = amendment(rows)
  if (!pair) {
    const first = rows.find((row) => (row.kind === 'add' || row.kind === 'del') && row.text.trim())
    return first ? [{ kind: first.kind, text: first.text }] : []
  }
  let left = 0,
    right = 0
  for (const { before, text, after } of pair) {
    const parts = words.segment(before + text + after)
    const first = parts.containing(before.length)
    const last = parts.containing(before.length + text.length - 1)
    if (first?.isWordLike) left = Math.max(left, before.length - first.index)
    if (last?.isWordLike)
      right = Math.max(right, last.index + last.segment.length - before.length - text.length)
  }
  const whole = pair.every((part) => left + right + part.text.length <= 14)
  return pair.map(({ kind, text, before, after }) => ({
    kind,
    text: whole ? before.slice(before.length - left) + text + after.slice(0, right) : text
  }))
}

/** Never decorate a loose occurrence of one word elsewhere in a draft. */
export function locatePhrase(text: string, part: Phrase, rendered = false): [number, number] | undefined {
  const line = part.before + part.text + part.after
  if (!part.text.trim()) return
  const offset = text.indexOf(line)
  if (offset < 0 || text.indexOf(line, offset + 1) >= 0) return
  if (offset && text[offset - 1] !== '\n') return
  if (offset + line.length < text.length && text[offset + line.length] !== '\n') return
  if (!rendered && part.line && text.slice(0, offset).split('\n').length !== part.line) return
  const start = offset + part.before.length
  return [start, start + part.text.length]
}
