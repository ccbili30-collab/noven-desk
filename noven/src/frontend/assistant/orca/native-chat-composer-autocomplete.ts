// Orca v1.4.214 398269228d (MIT, licenses/Orca.txt) · shared/native-chat/input/composer/native-chat-composer-autocomplete.ts
// Room member names are short; a longer run after `@` is prose.
const MAX_SPACED_MENTION = 64

// CJK prose often has no spaces. Keep word-internal @ in emails, package versions and paths literal.
const MENTION_TRIGGER =
  /(?<![^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー，。！？、：；（）【】《》「」『』“”‘’…—])@/gu
const MENTION_TRIGGER_AT = new RegExp(MENTION_TRIGGER.source, 'uy')

export function isMentionTriggerAt(value: string, at: number): boolean {
  MENTION_TRIGGER_AT.lastIndex = at
  // A sticky regex reads a negative or NaN lastIndex as 0.
  return value[at] === '@' && MENTION_TRIGGER_AT.test(value)
}

const LAST_WHITESPACE = /\s\S*$/
const RUN_SCAN_CHUNK = 256

// Scans back in chunks so a keystroke reads only the trailing whitespace-free run, not the draft.
function runStartBefore(text: string, end: number): number {
  for (let to = end; to > 0; to -= RUN_SCAN_CHUNK) {
    const from = Math.max(0, to - RUN_SCAN_CHUNK)
    const space = LAST_WHITESPACE.exec(text.slice(from, to))
    if (space) {
      return from + space.index + 1
    }
  }
  return 0
}

// Later `@`s in the same unspaced run belong to the first one's query, e.g. @assets/icon@2x.
function firstMentionTriggerInRun(text: string, end: number): number {
  MENTION_TRIGGER.lastIndex = runStartBefore(text, end)
  const trigger = MENTION_TRIGGER.exec(text)
  return trigger && trigger.index < end ? trigger.index : -1
}

/** The `@` token before the caret: one word, or several while `nameMatches` says a pickable room
 *  member's name still matches them (`@eng n`). A space after a completed name ends the suggestion. */
export function matchMentionTrigger(
  before: string,
  nameMatches?: (query: string) => boolean
): { query: string; start: number } | null {
  const single = firstMentionTriggerInRun(before, before.length)
  if (single !== -1) {
    return { query: before.slice(single + 1), start: single }
  }
  if (!nameMatches) {
    return null
  }
  const lastAt = before.lastIndexOf('@')
  const start = lastAt === -1 ? -1 : firstMentionTriggerInRun(before, lastAt + 1)
  const query = before.slice(start + 1)
  if (
    start === -1 ||
    query.length > MAX_SPACED_MENTION ||
    !/^[^\s][^\n]*$/.test(query) ||
    !nameMatches(query)
  ) {
    return null
  }
  return { query, start }
}
