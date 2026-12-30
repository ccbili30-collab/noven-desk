// Orca v1.4.214 398269228d (MIT, licenses/Orca.txt) · renderer/src/components/native-chat/drafts/native-chat-sent-prompt-history.ts
export type NativeChatSentPrompt = { id: string; prompt: string }
/** Stable ids survive incoming messages; editing the recalled text ends recall. */
export type NativeChatRecallPosition = { id: string; recalled: string }

export function isNativeChatRecallActive(
  position: NativeChatRecallPosition | null,
  draft: string
): position is NativeChatRecallPosition {
  return position !== null && position.recalled === draft
}

/** Start Back only from empty input; stop at the oldest prompt, clear past newest, and return null to leave the key to the caret. */
export function stepNativeChatPromptRecall(input: {
  direction: 'back' | 'forward'
  prompts: readonly NativeChatSentPrompt[]
  position: NativeChatRecallPosition | null
  draft: string
}): { position: NativeChatRecallPosition | null; draft: string } | null {
  const { prompts, position, draft } = input
  let active = -1
  if (isNativeChatRecallActive(position, draft)) {
    active = prompts.findIndex((prompt) => prompt.id === position.id)
    // An echo replaced by its transcript turn changes id but not text.
    if (active < 0) {
      active = prompts.findLastIndex((prompt) => prompt.prompt === position.recalled)
    }
  }
  if (active < 0 && (input.direction === 'forward' || draft !== '')) {
    return null
  }
  const next =
    input.direction === 'forward'
      ? prompts[active + 1]
      : prompts[active < 0 ? prompts.length - 1 : active - 1]
  if (next) {
    return { position: { id: next.id, recalled: next.prompt }, draft: next.prompt }
  }
  return input.direction === 'forward' ? { position: null, draft: '' } : null
}
