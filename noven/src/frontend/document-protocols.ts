import { documentMediaUrl, type DocumentOwner } from 'noven-ledger/document-client'
/** Authored resource and navigation URLs shared by Noven's Markdown and rich-text readers. */
import { useMarkdownDelegate } from './ui/primitives.tsx'
import { useMemo, useRef, type MouseEvent } from 'react'

/** A project link always resolves against the same visible files as the open desk. */
export type NovenLink = { readonly kind: 'file'; readonly path: string }

/** @param href - Authored URL. @returns Its Noven destination, or undefined for malformed or unsupported URLs. */
export function novenLink(href: string): NovenLink | undefined {
  let url: URL
  try {
    url = new URL(href)
  } catch (_error) {
    // Authored text may contain an incomplete URL.
    return undefined
  }
  if (url.protocol !== 'noven:' || url.hostname !== 'file' || url.username || url.password || url.port) return
  let parts: string[]
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch (_error) {
    // Invalid percent escapes have no navigation target.
    return undefined
  }
  if (!parts.length || parts.some(part => !part || part.startsWith('.') || /[\\/\0]/u.test(part))) return
  return { kind: 'file', path: parts.join('/') }
}

/** @param href - Authored link. @returns Whether it uses an external protocol supported by BlockNote or a validated Noven destination. */
export function documentLinkAllowed(href: string): boolean {
  let url: URL
  try {
    url = new URL(href, 'https://noven.local')
  } catch (_error) {
    // Invalid URL syntax cannot become a link mark.
    return false
  }
  return ['http:', 'https:', 'ftp:', 'ftps:', 'mailto:', 'tel:', 'callto:', 'sms:', 'cid:', 'xmpp:'].includes(url.protocol)
    || novenLink(href) !== undefined
}

/**
 * @param file Source document for relative image paths.
 * @returns Stable editor options and a capture handler for project links.
 */
export function useDocumentProtocols(file?: { session: DocumentOwner; path: string }): {
  readonly links: { readonly isValidLink: typeof documentLinkAllowed }
  readonly resolveFileUrl: (url: string) => Promise<string>
  readonly onMouseDownCapture: (event: MouseEvent<HTMLDivElement>) => void
  readonly onClickCapture: (event: MouseEvent<HTMLDivElement>) => void
} {
  const delegate = useMarkdownDelegate()
  const current = useRef({ delegate, file })
  current.current = { delegate, file }
  return useMemo(() => ({
    links: { isValidLink: documentLinkAllowed },
    resolveFileUrl: async url => {
      if (/^[a-z][\w+.-]*:/iu.test(url) && !/^(?:https?:|blob:|data:image\/)/iu.test(url)) return ''
      const source = current.current.file
      return source ? documentMediaUrl(source, url) : url
    },
    // Focusing the editor on press can put its link toolbar under the pointer
    // before release. Keep the click on project links, without navigating on press.
    onMouseDownCapture: event => {
      if (event.button === 0 && projectLink(event, current.current.delegate)) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onClickCapture: (event) => {
      const owner = current.current.delegate
      const href = projectLink(event, owner)
      if (!href) return
      event.preventDefault()
      event.stopPropagation()
      owner.openLink?.(href)
    },
  }), [])
}

function projectLink(event: MouseEvent<HTMLDivElement>, owner: ReturnType<typeof useMarkdownDelegate>) {
  if (!owner.openLink || !owner.linkProtocols?.includes('noven:')) return
  const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
  const href = anchor?.getAttribute('href')
  if (href && novenLink(href)) return href
}
