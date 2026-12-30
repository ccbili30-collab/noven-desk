/** A working page can include lines outside the requested passage. Keep it off screen if
 * it would reveal access details that the operation transcript normally conceals. */
export function privateWorkText(text: string): boolean {
  return (
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text) ||
    /\b(?:[a-z\d]+_)*(?:password|secret|token|(?:access|refresh)[_-]?token|client[_-]?secret|(?:access|account|api|private)[_-]?key)(?:\\?["'])?\s*[:=]\s*\S/i.test(
      text
    ) ||
    /--(?:password|token|secret|api-key)\s+\S/i.test(text) ||
    /\b(?:gh[pousr]_[\w-]{20,}|github_pat_[\w-]{20,}|glpat-[\w-]{20,}|sk-[\w-]{20,}|xox[baprse]-[\w-]{10,}|AKIA[A-Z\d]{16}|Bearer\s+[A-Za-z\d._~+/-]{20,})/i.test(
      text
    ) ||
    /\b[\w.%+-]{1,255}:[\w.%+-]+@(?=[^/\s])/.test(text)
  )
}
