// Adapted from Orca v1.4.309 src/shared/text/prose-url-boundary.ts (MIT, licenses/Orca.txt).
// Why not all non-ascii punctuation: titles keep `・`, `–` and `·` unencoded in a url
// (`/wiki/ジョン・スミス`), so only brackets, quotes, spaces and sentence marks end one.
// Escaped CJK sentence marks 、。，．！？：；｡､…‥— keep this module's chunk one-byte in V8.
const PROSE_URL_TERMINATOR_SOURCE = String.raw`(?![\0-\x7f])[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Z}\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1F\uFF1A\uFF1B\uFF61\uFF64\u2026\u2025\u2014]`
const PROSE_URL_TERMINATOR_RUN = new RegExp(`((?:${PROSE_URL_TERMINATOR_SOURCE})+)`, 'u')
const GLUED_CLOSER_SOURCE = String.raw`\)(?=(?![\0-\x7f])\p{L})`
const GLUED_CLOSER = new RegExp(GLUED_CLOSER_SOURCE, 'u')
const PAREN_OR_SCHEME = new RegExp(String.raw`(${GLUED_CLOSER_SOURCE})|[()]|:\/\/`, 'gu')

// Why count parens: `(https://x)대로` must end the url after its unbalanced `)`, while a title path
// like `/w/(여자)아이들` keeps its balanced `(...)`. Each autolinker then trims the trailing `)`.
/** The text cut after each url's first unbalanced `)` glued to a non-ascii letter; odd entries are empty. */
function cutAfterUnbalancedClosers(text: string): string[] {
  if (!GLUED_CLOSER.test(text)) {
    return [text]
  }
  const pieces: string[] = []
  let start = 0
  let depth = 0
  let urlEnded = false
  for (const match of text.matchAll(PAREN_OR_SCHEME)) {
    if (match[0] === '(') {
      depth++
    } else if (match[0] === '://') {
      depth = 0
      urlEnded = false
    } else if (depth > 0) {
      depth--
    } else if (match[1] && !urlEnded) {
      pieces.push(text.slice(start, match.index + 1), '')
      start = match.index + 1
      urlEnded = true
    }
  }
  pieces.push(text.slice(start))
  return pieces
}

/** The text cut around each run of terminators; odd entries are the runs, empty after an unbalanced `)`. */
export function splitAtProseUrlTerminators(text: string): string[] {
  return text
    .split(PROSE_URL_TERMINATOR_RUN)
    .flatMap((piece, index) => (index % 2 === 1 ? [piece] : cutAfterUnbalancedClosers(piece)))
}
