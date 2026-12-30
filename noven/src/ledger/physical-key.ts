import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'

/**
 * Compute the same local identity in the project host and a read-only history reader.
 * @param owner Identity scope of the selected project, empty for a directory itself.
 * @param info File metadata from a single observation, with nanosecond birth time.
 * @param alias Extra discriminator for a named alias or a volume without inode numbers.
 * @returns The stable key already stored with the project and its drafts.
 */
export function physicalKey(owner: string, info: BigIntStats, alias: string): string {
  return createHash('sha256').update([owner, info.dev, info.ino, info.birthtimeNs, alias].join('\0')).digest('hex')
}
