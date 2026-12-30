/** Ported from stablyai/orca 6c21a7f1, src/shared/git/commands/git-lock-contention.ts and git-command-failure-text.ts. MIT, licenses/Orca.txt. */
/** Read message/stderr/stdout: execFile duplicates stderr in message, while Orca’s dirty-removal errors attach status output to stdout.
 * Classifiers must agree across both shapes. Real Git refusals use error()/die() on stderr (2.25–2.55). */
export function readGitCommandFailureText(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return String(error)
  }
  const parts: string[] = []
  for (const field of ['message', 'stderr', 'stdout'] as const) {
    const value = (error as Record<string, unknown>)[field]
    if (typeof value === 'string' && value) {
      parts.push(value)
    }
  }
  return parts.join('\n')
}


// Why: only "another git process holds the lock" is transient; a CAS mismatch (`cannot lock ref ...: is at X but expected Y`) is not.
const GIT_LOCK_CONTENTION_PATTERNS = [
  /Unable to create '[^'\n]*\.lock': File exists/i,
  /could not lock config file [^\n]*: File exists/i
]

export const GIT_LOCK_CONTENTION_RETRY_DELAYS_MS: readonly number[] = [50, 150, 400]

export function isGitLockContentionFailure(error: unknown): boolean {
  const text = readGitCommandFailureText(error)
  return GIT_LOCK_CONTENTION_PATTERNS.some((pattern) => pattern.test(text))
}

/** Re-runs `attempt` after each lock-contention failure; any other failure, or the last one, is thrown. */
export async function retryOnGitLockContention<T>(
  attempt: () => Promise<T>,
  delaysMs: readonly number[] = GIT_LOCK_CONTENTION_RETRY_DELAYS_MS
): Promise<T> {
  for (let retry = 0; ; retry += 1) {
    try {
      return await attempt()
    } catch (error) {
      const delayMs = delaysMs[retry]
      if (delayMs === undefined || !isGitLockContentionFailure(error)) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
}
