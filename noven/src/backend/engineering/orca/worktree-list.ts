/** Ported from stablyai/orca 6c21a7f1, src/shared/git/worktrees/git-worktree-porcelain-parser.ts and shared/git/paths/git-cquoted-path.ts. MIT, licenses/Orca.txt. */
type GitWorktreeInfo = {
  path: string
  head: string
  branch: string
  isBare: boolean
  isSparse?: boolean
  locked?: boolean
  lockReason?: string
  /** Git 2.36+ reports prunable registration; older Git needs a directory-existence probe. */
  prunable?: boolean
  prunableReason?: string
  /** Git lists the main checkout first; linked worktrees set false. */
  isMainWorktree: boolean
}

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

/** Copy substrings >= 13 chars so V8 SlicedStrings don't pin the full `git worktree list` stdout in memory. */
function detachPorcelainString(value: string): string {
  if (value.length < 13) {
    return value
  }
  return utf8Decoder.decode(utf8Encoder.encode(value))
}

export function parseWorktreeList(
  output: string,
  options: { nulDelimited?: boolean } = {}
): GitWorktreeInfo[] {
  const worktrees: GitWorktreeInfo[] = []
  const blocks = options.nulDelimited ? splitNulWorktreeList(output) : splitLineWorktreeList(output)

  for (const lines of blocks) {
    if (lines.length === 0) {
      continue
    }

    let path = ''
    let head = ''
    let branch = ''
    let isBare = false
    let isSparse = false
    let locked = false
    let lockReason = ''
    let prunable = false
    let prunableReason = ''

    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        path = detachPorcelainString(line.slice('worktree '.length))
      } else if (line.startsWith('HEAD ')) {
        head = detachPorcelainString(line.slice('HEAD '.length))
      } else if (line.startsWith('branch ')) {
        branch = detachPorcelainString(line.slice('branch '.length))
      } else if (line === 'bare') {
        isBare = true
      } else if (line === 'sparse') {
        isSparse = true
      } else if (line === 'locked' || line.startsWith('locked ')) {
        locked = true
        const rawReason = line.slice('locked'.length).trim()
        lockReason = detachPorcelainString(
          options.nulDelimited ? rawReason : decodeGitCQuotedPath(rawReason)
        )
      } else if (line === 'prunable' || line.startsWith('prunable ')) {
        // Git 2.31+ marks missing-directory registrations; ignoring prunable shows stale worktrees as live (#8389).
        prunable = true
        const rawReason = line.slice('prunable'.length).trim()
        prunableReason = detachPorcelainString(
          options.nulDelimited ? rawReason : decodeGitCQuotedPath(rawReason)
        )
      }
    }

    if (path) {
      // `git worktree list` always emits the main working tree first.
      worktrees.push({
        path,
        head,
        branch,
        isBare,
        ...(isSparse ? { isSparse } : {}),
        ...(locked ? { locked: true } : {}),
        ...(lockReason ? { lockReason } : {}),
        ...(prunable ? { prunable: true } : {}),
        ...(prunableReason ? { prunableReason } : {}),
        isMainWorktree: worktrees.length === 0
      })
    }
  }

  return worktrees
}

function splitLineWorktreeList(output: string): string[][] {
  return output
    .trim()
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim().split(/\r?\n/))
}

function splitNulWorktreeList(output: string): string[][] {
  if (!output.includes('\0')) {
    return splitLineWorktreeList(output)
  }

  const blocks: string[][] = []
  let currentBlock: string[] = []

  for (const field of output.split('\0')) {
    if (field) {
      currentBlock.push(field)
      continue
    }
    if (currentBlock.length > 0) {
      blocks.push(currentBlock)
      currentBlock = []
    }
  }

  if (currentBlock.length > 0) {
    blocks.push(currentBlock)
  }

  return blocks
}

export function decodeGitCQuotedPath(value: string): string {
  if (value.length < 2 || value[0] !== '"' || value.at(-1) !== '"') {
    return value
  }

  let decoded = ''
  for (let index = 1; index < value.length - 1; index += 1) {
    const char = value[index]
    if (char !== '\\') {
      decoded += char
      continue
    }

    index += 1
    const escaped = value[index]!
    switch (escaped) {
      case 'a':
        decoded += '\u0007'
        break
      case 'b':
        decoded += '\b'
        break
      case 'f':
        decoded += '\f'
        break
      case 'n':
        decoded += '\n'
        break
      case 'r':
        decoded += '\r'
        break
      case 't':
        decoded += '\t'
        break
      case 'v':
        decoded += '\v'
        break
      case '\\':
      case '"':
        decoded += escaped
        break
      default:
        if (/[0-7]/.test(escaped)) {
          const bytes: number[] = []
          let octalStart = index
          while (octalStart < value.length - 1) {
            let octal = value[octalStart]!
            let octalEnd = octalStart
            while (
              octalEnd + 1 < value.length - 1 &&
              octal.length < 3 &&
              /[0-7]/.test(value[octalEnd + 1]!)
            ) {
              octalEnd += 1
              octal += value[octalEnd]
            }
            bytes.push(Number.parseInt(octal, 8))
            index = octalEnd
            if (value[index + 1] !== '\\' || !/[0-7]/.test(value[index + 2] ?? '')) {
              break
            }
            octalStart = index + 2
          }
          // Git octal-escapes adjacent UTF-8 bytes; per-byte character decoding corrupts localized lock reasons.
          decoded += new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(bytes))
        } else {
          decoded += escaped
        }
        break
    }
  }

  return decoded
}
