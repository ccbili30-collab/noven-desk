/** Ported from stablyai/orca 6c21a7f1, src/shared/text/surrogate-safe-text-slice.ts and
 * src/shared/file-search/search-match-line-parts.ts. MIT, licenses/Orca.txt. Only the text-only match fields. */
// UTF-16 slice bounds can split astral characters and leave lone surrogates rendered as U+FFFD.

/** Cut to `limit` UTF-16 code units without splitting a trailing surrogate pair. */
export function sliceAtCodeUnitLimit(value: string, limit: number): string {
  if (limit <= 0) {
    return ''
  }
  if (value.length <= limit) {
    return value
  }
  const end = isHighSurrogate(value.charCodeAt(limit - 1)) ? limit - 1 : limit
  return value.slice(0, end)
}

export function sliceFromCodeUnitStart(value: string, start: number): string {
  if (start <= 0) {
    return value
  }
  if (start >= value.length) {
    return ''
  }
  const from = isLowSurrogate(value.charCodeAt(start)) ? start + 1 : start
  return value.slice(from)
}

/** Keep at most the last `limit` UTF-16 code units without splitting a leading surrogate pair. */
export function sliceTailAtCodeUnitLimit(value: string, limit: number): string {
  if (limit <= 0) {
    return ''
  }
  if (value.length <= limit) {
    return value
  }
  return sliceFromCodeUnitStart(value, value.length - limit)
}

/** Cut to `limit` code units, then append an ellipsis past the limit only when the text was longer. */
export function ellipsizeCodeUnits(value: string, limit: number): string {
  return value.length > limit ? `${sliceAtCodeUnitLimit(value, limit)}\u2026` : value
}

export function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

export function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

type SearchMatch = {
  lineContent: string
  column: number
  matchLength: number
  displayColumn?: number
  displayMatchLength?: number
}

// Keep nearby context so long prefixes do not push the match out of view.
const BEFORE_MAX = 26

/** A result line split around its match, with the text before it trimmed to a little context. */
export function searchMatchLineParts(
  match: Pick<SearchMatch, 'lineContent' | 'column' | 'matchLength' | 'displayColumn' | 'displayMatchLength'>,
): { before: string; match: string; after: string } {
  const content = match.lineContent
  const col = (match.displayColumn ?? match.column) - 1
  const len = match.displayMatchLength ?? match.matchLength
  if (col >= 0 && col + len <= content.length) {
    const rawBefore = content.slice(0, col).trimStart()
    const before =
      rawBefore.length > BEFORE_MAX
        ? `…${sliceTailAtCodeUnitLimit(rawBefore, BEFORE_MAX).replace(/^\p{M}+/u, '')}`
        : rawBefore
    return { before, match: content.slice(col, col + len), after: content.slice(col + len) }
  }
  return { before: content, match: '', after: '' }
}
