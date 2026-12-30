/** Ported from stablyai/orca 6c21a7f1, src/main/providers/local-pty/local-pty-executable-spawn.ts and main/windows/bundled-conpty-fallback.ts. MIT, licenses/Orca.txt. */
import { accessSync, existsSync, statSync, chmodSync, constants as fsConstants } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node-pty'
import type { IPty } from 'node-pty'

const UNIX_SHELL_FALLBACKS = ['/bin/zsh', '/bin/bash', '/bin/sh'] as const
function getNodePtySpawnHelperCandidates() {
  const root = createRequire(import.meta.url).resolve('node-pty/package.json')
  return ['build/Release', 'build/Debug', 'prebuilds/' + process.platform + '-' + process.arch].map(dir =>
    join(root, '..', dir, 'spawn-helper'))
}

export function getShellValidationError(shellPath: string): string | null {
  if (!existsSync(shellPath)) {
    return (
      `Shell "${shellPath}" does not exist. ` +
      `Set a valid SHELL environment variable or install zsh/bash.`
    )
  }
  try {
    accessSync(shellPath, fsConstants.X_OK)
  } catch {
    return `Shell "${shellPath}" is not executable. Check file permissions.`
  }
  return null
}

/** Resolve absolute Unix paths before fork; leave bare/relative commands to execvp PATH/cwd lookup. */
export function resolveUnixShellPath(shellPath: string): string {
  if (!isAbsolute(shellPath)) {
    return shellPath
  }
  const candidates = [
    shellPath,
    ...UNIX_SHELL_FALLBACKS.filter((candidate) => candidate !== shellPath)
  ]
  const resolved = candidates.find((candidate) => getShellValidationError(candidate) === null)
  if (resolved) {
    return resolved
  }
  throw new Error(`No executable Unix shell found (tried: ${candidates.join(', ')})`)
}

/** Packaged macOS asar can lose spawn-helper +x and cause first-launch EACCES; other platforms do not use it. */
export function ensureNodePtySpawnHelperExecutable(): void {
  if (process.platform !== 'darwin') {
    return
  }

  try {
    for (const candidate of getNodePtySpawnHelperCandidates()) {
      if (!existsSync(candidate)) {
        continue
      }
      const mode = statSync(candidate).mode
      if ((mode & 0o111) !== 0) {
        return
      }
      chmodSync(candidate, mode | 0o755)
      return
    }
  } catch (error) {
    console.warn(
      `[pty] Failed to ensure node-pty spawn-helper is executable: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

// Failures specific to Orca's bundled conpty.dll path; pipe-creation failures are transient and stay out.
const BUNDLED_CONPTY_FAILURE_PREFIXES = [
  'Cannot launch conpty: ConptyCreatePseudoConsole failed',
  'Cannot launch conpty: GetProcAddress(ConptyCreatePseudoConsole) failed',
  'Failed to load conpty.dll',
  'Cannot find conpty.dll',
  'Failed to get conpty.node module'
]

// Re-try the bundled ConPTY after this long or this many system spawns, so a one-off failure cannot pin a long-lived daemon.
export const BUNDLED_CONPTY_RETRY_AFTER_MS = 10 * 60_000
export const BUNDLED_CONPTY_RETRY_AFTER_SPAWNS = 20

type BundledConptyMemo = { message: string; at: number; systemSpawns: number }

// Set once the system ConPTY has replaced a failed bundled one; later spawns skip the bundled attempt until it expires.
let bundledConptyFailure: BundledConptyMemo | null = null
// Why separate from the memo: re-pinning after an expiry retry must not repeat the warning.
let fallbackLogged = false

function memoActive(memo: BundledConptyMemo): boolean {
  return (
    Date.now() - memo.at < BUNDLED_CONPTY_RETRY_AFTER_MS &&
    memo.systemSpawns < BUNDLED_CONPTY_RETRY_AFTER_SPAWNS
  )
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function isBundledConptyFailure(error: unknown): boolean {
  const message = errorMessage(error)
  return BUNDLED_CONPTY_FAILURE_PREFIXES.some((prefix) => message.startsWith(prefix))
}

/**
 * Spawn on the bundled ConPTY, retrying on the system ConPTY when the bundled DLL or its
 * console host cannot start (#47506). Off Windows this is a plain spawn.
 */
export function spawnWithSystemConptyFallback<T extends IPty>(
  spawn: (useConptyDll: boolean) => T,
  label: string
): T {
  if (process.platform !== 'win32') {
    return spawn(false)
  }
  const proc = spawnPreferringBundledConpty(spawn, label)
  return proc
}

function spawnPreferringBundledConpty<T>(spawn: (useConptyDll: boolean) => T, label: string): T {
  if (bundledConptyFailure !== null && memoActive(bundledConptyFailure)) {
    bundledConptyFailure.systemSpawns += 1
    return spawn(false)
  }
  try {
    const proc = spawn(true)
    if (bundledConptyFailure !== null) {
      bundledConptyFailure = null
      console.warn(`[pty] Bundled ConPTY works again for "${label}"; leaving the system ConPTY`)
    }
    return proc
  } catch (bundledError) {
    if (!isBundledConptyFailure(bundledError)) {
      throw bundledError
    }
    let proc: T
    try {
      proc = spawn(false)
    } catch (systemError) {
      // Why keep both: the bundled message names the DLL and HRESULT, the system one rules it in or out.
      throw new Error(
        `${errorMessage(bundledError)}; system ConPTY fallback also failed: ${errorMessage(systemError)}`
      )
    }
    // Why memo only on success: if both failed, the cause may be transient and not bundled-specific.
    bundledConptyFailure = { message: errorMessage(bundledError), at: Date.now(), systemSpawns: 0 }
    if (!fallbackLogged) {
      fallbackLogged = true
      console.warn(
        `[pty] Bundled ConPTY failed for "${label}" (${bundledConptyFailure.message}); using the system ConPTY and retrying the bundled one periodically`
      )
    }
    return proc
  }
}

export function spawnPtyExecutable(file: string, args: string[], options: { cols: number; rows: number; cwd: string; env: Record<string,string> }) {
  ensureNodePtySpawnHelperExecutable()
  return spawnWithSystemConptyFallback(useConptyDll => spawn(file, args, {
    ...options, name: 'xterm-256color', ...(process.platform === 'win32' ? { useConptyDll } : {}),
  }), file)
}
