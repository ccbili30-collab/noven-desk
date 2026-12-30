/**
 * Report an unusable file or folder selection.
 * @param reason Explanation to report to the requesting operation.
 * @returns A refusal distinguishable from a missing or occupied path.
 */
export function invalidEntry(reason = 'Invalid workspace entry'): Error {
  return Object.assign(new Error(reason), { code: 'EINVAL' })
}
