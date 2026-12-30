import type { Element, Root } from 'hast'

/** Locate a verified source range after parsing. Repeated sentences in other sections
 * never match by accident. Rendered punctuation can differ from the source.
 * @param source Original text passed to the Markdown parser.
 * @param span Half-open offsets in the original, including any formatting.
 * @returns A transformer that marks only visible text inside the selection.
 */
export function passage(source: string, span: readonly [number, number]) {
  return () => (tree: Root) => {
    function visit(parent: Root | Element) {
      for (let i = parent.children.length - 1; i >= 0; i--) {
        const node = parent.children[i]!
        const from = node.position?.start.offset, to = node.position?.end.offset
        if (from !== undefined && to !== undefined && (to <= span[0] || from >= span[1])) continue
        if (node.type === 'element') {
          // Code blocks have their own copy control and syntax renderer.
          if (node.tagName === 'pre') {
            const code = node.children[0]
            const content = code?.type === 'element' && code.children[0]
            if (!content || content.type !== 'text' || from === undefined || to === undefined) continue
            const value = content.value.replace(/\n$/, '')
            const block = source.slice(from, to)
            const at = block.indexOf(value)
            if (!value || at < 0 || block.indexOf(value, at + 1) >= 0) continue
            const begin = Math.max(0, span[0] - from - at)
            const end = Math.min(value.length, span[1] - from - at)
            if (end > begin) {
              node.properties['data-read-from'] = begin
              node.properties['data-read-to'] = end
            }
          } else visit(node)
        } else if (parent.type === 'element' && node.type === 'text' && from !== undefined && to !== undefined) {
          const value = node.value
          const plain = source.slice(from, to) === value
          if (!plain && (span[0] > from || span[1] < to)) continue
          const left = plain ? Math.max(0, span[0] - from) : 0
          const right = plain ? Math.min(value.length, span[1] - from) : value.length
          const selected = value.slice(left, right)
          if (!selected.trim()) continue
          parent.children.splice(i, 1,
            { type:'text', value:value.slice(0, left) },
            { type:'element', tagName:'mark', properties:{'data-passage':true}, children:[{type:'text', value:selected}] },
            { type:'text', value:value.slice(right) })
        }
      }
    }
    visit(tree)
  }
}
