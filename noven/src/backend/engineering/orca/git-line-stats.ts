/** Ported from stablyai/orca 6c21a7f1, src/shared/git/status/git-uncommitted-line-stats.ts and
 * src/shared/git/commands/nul-delimited-fields.ts. MIT, licenses/Orca.txt. Only NUL-delimited input. */
function* iterateNulDelimitedFields(value: string): Generator<string> {
  let start = 0
  while (start <= value.length) {
    const end = value.indexOf('\0', start)
    if (end === -1) {
      yield value.slice(start)
      return
    }
    yield value.slice(start, end)
    start = end + 1
  }
}

type GitLineStats = { added?: number | undefined; removed?: number | undefined }

function parseNumstatCount(value: string): number | undefined {
  // git reports binary files as '-' in the numstat columns.
  if (value === '-') {
    return undefined
  }
  const count = Number.parseInt(value, 10)
  return Number.isFinite(count) ? count : undefined
}

export function parseNulDelimitedNumstat(
  stdout: string,
  onRenameSource?: (path: string) => void
): Map<string, GitLineStats> {
  const stats = new Map<string, GitLineStats>()
  const records = iterateNulDelimitedFields(stdout)[Symbol.iterator]()
  for (let next = records.next(); !next.done; next = records.next()) {
    const record = next.value
    if (!record) {
      continue
    }
    const parts = record.split('\t')
    const rawPath = parts.slice(2).join('\t')
    let path = rawPath
    if (!path) {
      // Git -z emits rename paths as: "added<TAB>removed<TAB>\0old\0new\0".
      // The empty header path is followed by the preimage and postimage.
      const oldPath = records.next().value
      if (oldPath) {
        onRenameSource?.(oldPath)
      }
      path = records.next().value ?? ''
    }
    if (!path) {
      continue
    }
    stats.set(path, {
      added: parseNumstatCount(parts[0] ?? ''),
      removed: parseNumstatCount(parts[1] ?? '')
    })
  }
  return stats
}
