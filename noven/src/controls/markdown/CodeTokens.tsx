import { memo, type ReactNode } from 'react'
import { createLowlight } from 'lowlight'
import type { RootContent } from 'hast'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import diff from 'highlight.js/lib/languages/diff'

const highlighter = createLowlight({ javascript, typescript, python, json, bash, css, xml, diff })
highlighter.registerAlias({ bash: ['shell', 'sh', 'zsh'], typescript: ['tsx'], javascript: ['jsx'] })

function spans(nodes: RootContent[]): ReactNode {
  return nodes.map((node, i) => {
    if (node.type === 'text') return node.value
    if (node.type !== 'element') return null
    const classes = node.properties.className
    return (
      <span key={i} className={Array.isArray(classes) ? classes.join(' ') : ''}>
        {spans(node.children)}
      </span>
    )
  })
}

/** Highlight only explicitly identified grammars. Tokens become inert text or spans. */
export default memo(function CodeTokens({ code, language }: { code: string; language: string }) {
  if (!highlighter.registered(language)) return code
  try {
    return spans(highlighter.highlight(language, code).children)
  } catch {
    return code
  }
})
