/** Ported from stablyai/orca 6c21a7f1, src/shared/shell/launch/shell-argument-quoting.ts. MIT, licenses/Orca.txt. */
/** POSIX sh single-quoting: each `'` closes the quote, is escaped, and reopens it (`'\''`). */
export function quotePosixShell(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

/** A non-empty word of only `A-Za-z0-9_./@:-`: parses the same bare in sh, zsh, fish, nu and tcsh. */
export function isPlainShellWord(value: string): boolean {
  return /^[a-zA-Z0-9_./@:-]+$/.test(value)
}

/** As `quotePosixShell`, but a plain word (`isPlainShellWord`) stays bare. */
export function quotePosixShellUnlessPlain(value: string): string {
  return isPlainShellWord(value) ? value : quotePosixShell(value)
}
