/** [设计意图] 人读到排版后的回复，复制得到原文。沿用 Orca 的中文、列表和换行处理，
 * 仅接受文本语法，舍弃可执行内容和自动远程图片。超大或损坏的单条回复降为可复制原文，
 * 不能让一条消息卡死整间工作室。导航由当前项目统一确认。 */
import { Button } from '../Button.tsx'
import { Component, lazy, memo, Suspense, type ReactNode } from 'react'
import Markdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import type { PluggableList } from 'unified'
import { remarkLineBreaks } from './orca/remark-line-breaks.ts'
import { remarkNativeChatListItemNumbers } from './orca/native-chat-markdown-list-item-numbers.ts'
import { remarkAutolinkLiteralProseBoundary } from './orca/remark-autolink-literal-prose-boundary.ts'
import { CopyButton } from '../CopyButton.tsx'
import { useMarkdownDelegate } from './MarkdownDelegate.tsx'
import { textLabels as t } from './locales.ts'
import { passage } from './passage.ts'
import './markdown.css'

const CodeTokens = lazy(() => import('./CodeTokens.tsx'))
const plugins: PluggableList = [
  [remarkGfm, { singleTilde: false }],
  remarkCjkFriendly,
  remarkNativeChatListItemNumbers,
  remarkAutolinkLiteralProseBoundary,
  remarkLineBreaks,
]

// Chat line breaks are synthetic nodes without source coordinates. A document
// keeps the parser's text nodes so adjacent lines can be distinguished.
const documentPlugins = plugins.filter(plugin => plugin !== remarkLineBreaks)

// A local file destination is input to the project's document resolver only.
// Never create a file: anchor or pass it to the desktop's external URL handler.
function destination(value: string, key: string) {
  if (key === 'href' && /^file:\/\/\/[^/]/i.test(value) && !value.includes('\\')) {
    const url = URL.parse(value)
    if (url?.protocol === 'file:' && !url.host) return url.pathname
    return ''
  }
  return defaultUrlTransform(value)
}

function Link({ href, children }: { href?: string | undefined; children?: ReactNode }) {
  const { openExternalLink, openFile } = useMarkdownDelegate()
  if (!href || /[\u0000-\u001f\\]/.test(href)) return <>{children}</>
  const url = URL.parse(href)
  if (url && /^https?:$/i.test(url.protocol) && !url.username && !url.password) {
    return (
      <a
        href={url.href}
        target="_blank"
        rel="noopener noreferrer"
        title={url.href}
        onClick={
          openExternalLink &&
          ((e) => {
            e.preventDefault()
            openExternalLink(url.href)
          })
        }
      >
        {children}
      </a>
    )
  }
  if (openFile && !url && !/^(?:\/\/|#|\?)/.test(href)) {
    try {
      const path = decodeURIComponent(href.split('#')[0]!)
      return (
        <Button variant="plain" type="button" title={path} onClick={() => openFile(path)}>
          {children}
        </Button>
      )
    } catch {
      /* Malformed destinations still have readable labels. */
    }
  }
  return <>{children}</>
}

const elements: Components = {
  a: Link,
  img: ({ alt }) => <span>{alt || t.image}</span>,
  table: ({ children }) => (
    <div className="nv-prose-table" tabIndex={0} role="region" aria-label={t.table}>
      <table>{children}</table>
    </div>
  ),
  pre: ({ node, children }) => {
    const inner = node?.children[0]
    if (inner?.type !== 'element' || inner.tagName !== 'code') return <pre>{children}</pre>
    const code = inner.children
      .map((n) => (n.type === 'text' ? n.value : ''))
      .join('')
      .replace(/\n$/, '')
    const language = /^language-([\w+#.-]{1,32})$/i.exec(String(inner.properties.className))?.[1]?.toLowerCase() ?? ''
    const begin = node?.properties['data-read-from']
    const end = node?.properties['data-read-to']
    return (
      <div className="nv-prose-code">
        <div>
          <span>{language || t.code}</span>
          <CopyButton text={code} label={t.copy} copied={t.copied} failed={t.failed} />
        </div>
        <pre tabIndex={0}>
          <code>
            {typeof begin === 'number' && typeof end === 'number'
              ? <>{code.slice(0, begin)}<mark data-passage="">{code.slice(begin, end)}</mark>{code.slice(end)}</>
              : language && code.length < 24000 ? (
              <Suspense fallback={code}>
                <CodeTokens code={code} language={language} />
              </Suspense>
            ) : (
              code
            )}
          </code>
        </pre>
      </div>
    )
  },
}

class SafeProse extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <div className="nv-prose-raw">{this.props.text}</div> : this.props.children
  }
}

/** Shared Markdown for complete and partial answers. No HTML parser, image fetch or script execution. */
export const MarkdownText = memo(function MarkdownText({ text, span }: { text: string; span?: readonly [number,number] }) {
  if (text.length > 64000 || text.split('\n', 2001).length > 2000) return <div className="nv-prose-raw">{text}</div>
  return (
    <div className="nv-prose" dir="auto">
      <SafeProse text={text}>
        <Markdown urlTransform={destination} remarkPlugins={span ? documentPlugins : plugins} components={elements}
          {...(span && { rehypePlugins: [passage(text, span)] })}>
          {text}
        </Markdown>
      </SafeProse>
    </div>
  )
})
