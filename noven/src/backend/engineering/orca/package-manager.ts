/** Ported from stablyai/orca 6c21a7f1, src/shared/workspace-setup/setup-script-package-manager-suggestion.ts, setup-script-import-parsers.ts, text/byte-order-mark.ts. MIT, licenses/Orca.txt. */
type SetupScriptImportFileRead = (name: string) => Promise<string | null>
type SetupScriptImportFileExists = (name: string) => Promise<boolean>
type SetupScriptImportCandidate = { provider: string; label: string; files: string[]; setup: string; unsupportedFields: string[] }
const isSetupScriptImportFieldWithinLimit = (field: string) => field.length <= 65536 && Buffer.byteLength(field) <= 65536
export function hasByteOrderMark(content: string): boolean {
  return content.charCodeAt(0) === 0xfeff
}

export function withoutByteOrderMark(content: string): string {
  return hasByteOrderMark(content) ? content.slice(1) : content
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function parseJsonObject(content: string | null): Record<string, unknown> | null {
  if (!content) {
    return null
  }
  try {
    return asRecord(JSON.parse(withoutByteOrderMark(content)))
  } catch {
    return null
  }
}

const PACKAGE_JSON_PATH = 'package.json'
type PackageManagerName = 'pnpm' | 'bun' | 'yarn' | 'npm'

const PACKAGE_MANAGER_LOCKFILES = [
  { path: 'pnpm-lock.yaml', manager: 'pnpm', setup: 'pnpm install' },
  { path: 'bun.lock', manager: 'bun', setup: 'bun install' },
  { path: 'bun.lockb', manager: 'bun', setup: 'bun install' },
  { path: 'yarn.lock', manager: 'yarn', setup: 'yarn install' },
  { path: 'package-lock.json', manager: 'npm', setup: 'npm install' },
  { path: 'npm-shrinkwrap.json', manager: 'npm', setup: 'npm install' }
] as const

export async function inspectPackageManagerSetupCandidate(
  readFile: SetupScriptImportFileRead,
  fileExists?: SetupScriptImportFileExists
): Promise<SetupScriptImportCandidate | null> {
  const packageJsonContent = await readFile(PACKAGE_JSON_PATH)
  const packageJson = parseJsonObject(packageJsonContent)
  if (!packageJson) {
    return null
  }

  const packageManager = getPackageManagerName(packageJson.packageManager)
  const packageManagerSetup = packageManager ? getPackageManagerSetup(packageManager) : null
  if (packageManagerSetup) {
    return {
      provider: 'package-manager',
      label: 'package manager',
      files: [PACKAGE_JSON_PATH],
      setup: packageManagerSetup,
      unsupportedFields: []
    }
  }

  const checkFileExists = fileExists ?? fallbackFileExists(readFile)
  const lockfileReads = await Promise.all(
    PACKAGE_MANAGER_LOCKFILES.map(async (entry) => ({
      ...entry,
      exists: await checkFileExists(entry.path)
    }))
  )
  const lockfiles = lockfileReads.filter((entry) => entry.exists)
  const lockfileManagers = new Set(lockfiles.map((entry) => entry.manager))
  const selectedLockfile = lockfileManagers.size === 1 ? lockfiles[0] : null
  if (lockfileManagers.size > 1) {
    return null
  }
  const setup = selectedLockfile?.setup ?? 'npm install'

  return {
    provider: 'package-manager',
    label: 'package manager',
    files: selectedLockfile ? [selectedLockfile.path] : [PACKAGE_JSON_PATH],
    setup,
    unsupportedFields: []
  }
}

function fallbackFileExists(readFile: SetupScriptImportFileRead): SetupScriptImportFileExists {
  return async (relativePath) => (await readFile(relativePath)) !== null
}

function getPackageManagerName(value: unknown): PackageManagerName | null {
  if (typeof value !== 'string' || !isSetupScriptImportFieldWithinLimit(value)) {
    return null
  }
  const packageManager = value.trim().toLowerCase()
  if (packageManager.startsWith('pnpm@')) {
    return 'pnpm'
  }
  if (packageManager.startsWith('bun@')) {
    return 'bun'
  }
  if (packageManager.startsWith('yarn@')) {
    return 'yarn'
  }
  if (packageManager.startsWith('npm@')) {
    return 'npm'
  }
  return null
}

function getPackageManagerSetup(packageManager: PackageManagerName): string {
  switch (packageManager) {
    case 'pnpm':
      return 'pnpm install'
    case 'bun':
      return 'bun install'
    case 'yarn':
      return 'yarn install'
    case 'npm':
      return 'npm install'
  }
}
