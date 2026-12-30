import type { DeskTile } from './workspace-board.ts'

/**
 * Keep the address verbatim, including case, signed queries and fragments.
 * @param id Stable sticker ID, unrelated to the URL or title.
 * @param address Absolute web address for this original.
 * @param label Optional editable caption. Never used to reload a page.
 * @returns A complete web original, or undefined for an unusable address.
 */
export function webSticker(
  id: string,
  address: unknown,
  label?: unknown,
): (DeskTile & { url: string; entityKind: 'web.url' }) | undefined {
  const url = typeof address === 'string' ? address.trim() : ''
  if (!/^https?:\/\/[^\s\p{Cc}]+$/iu.test(url) || !URL.canParse(url)) return
  const title = webCaption(url, label)
  return { id, title, url, entityKind: 'web.url', col: 0, row: 0, w: 6, h: 4 } satisfies DeskTile
}

/** Give a verified address the same caption on the desk and in the trash. */
export function webCaption(url: string, label?: unknown) {
  // An auto-generated caption must not reproduce credentials, query or fragment in the desk or a conversation.
  const caption = typeof label === 'string' ? label.trim() : ''
  const normalized = url.replace(/^https?:\/\//iu, '').replace(/\/$/u, '')
  const site = new URL(url)
  return caption && caption !== url && caption !== normalized
    ? caption
    : site.host + site.pathname.replace(/\/$/u, '')
}
