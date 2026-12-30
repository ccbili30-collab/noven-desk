import { memo } from 'react'
import { splitFileTitle } from './fileGlyph.tsx'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Only the middle may shrink. Preserve combining marks, the final version and the actual suffix. */
function tailStart(name: string) {
  if (name.length < 6) return name.length
  const parts = graphemes.segment(name)
  const last = parts.containing(name.length - 1)?.index ?? name.length
  const before = parts.containing(last - 1)?.index ?? last
  return before > 2 ? before : name.length
}

/** Keep the complete original label in text and in the accessible name, even when space runs out. */
export const TreeCaption = memo(function TreeCaption({
  name,
  folder = false,
}: {
  name: string
  folder?: boolean
}) {
  const { label } = splitFileTitle(name, !folder)
  const start = tailStart(label)
  const ext = name.slice(label.length)
  return (
    <span className="nv-stree-lbl nv-tree-caption">
      <span>{label.slice(0, start)}</span>
      {start < label.length && <span>{label.slice(start)}</span>}
      {ext && <span className="nv-tree-suffix">{ext}</span>}
    </span>
  )
})
