import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'

/** Only parsed bullets may change. A line beginning with an asterisk inside a code block is literal text. */
function withBullets(text: string, marker: '-' | '+') {
  if (!text.includes('* ')) return text
  const pieces: string[] = []
  let end = 0
  function visit(node: Nodes) {
    if (node.type === 'listItem') {
      const start = node.position?.start.offset
      if (start !== undefined && text[start] === '*') {
        pieces.push(text.slice(end, start), marker)
        end = start + 1
      }
    }
    if ('children' in node) node.children.forEach(visit)
  }
  visit(fromMarkdown(text))
  return end ? pieces.join('') + text.slice(end) : text
}

/**
 * The block editor writes all unordered lists with asterisks. Reuse a consistent
 * manuscript marker only if it restores the complete text on the first export.
 * @param original Source body after line-ending normalization.
 * @param exported Body after loading and immediately exporting the untouched document.
 * @returns A spelling-preserving writer, or undefined when the layout must stay read-only.
 */
export function manuscriptWriter(original: string, exported: string): ((text: string) => string) | undefined {
  if (original === exported) return text => text
  if (original.length !== exported.length) return
  let at = 0
  while (at < original.length && original[at] === exported[at]) at++
  const marker = original[at]
  if (exported[at] !== '*' || (marker !== '-' && marker !== '+')) return
  const write = (text: string) => withBullets(text, marker)
  if (write(exported) === original) return write
}
