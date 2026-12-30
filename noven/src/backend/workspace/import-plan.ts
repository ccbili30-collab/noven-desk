import type { ImportReport } from 'noven-ledger/project-import'
import { projectName, projectParts, readZip, sanitizeDirName } from 'noven-ledger'

const isZip = (bytes: Uint8Array): boolean => bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b

function suggestionOf(fileName: string): string {
  const stem = fileName.replace(/(?:\.novex\.zip|\.[^.]+)$/iu, '').trim() || '导入'
  return sanitizeDirName(stem) || '导入'
}

export interface ImportPlan {
  readonly report: ImportReport
  readonly archive?: { entries: Map<string, Uint8Array> }
}

/** @returns A byte-preserving file, or a complete package requiring its own folder. */
export function planImport(bytes: Uint8Array, fileName: string, asFile: boolean): ImportPlan {
  const suggestion = suggestionOf(fileName)
  const plain: ImportPlan = { report: { kind: 'file', files: [{ path: fileName, size: bytes.length }], suggestion } }
  if (asFile) return plain
  if (isZip(bytes)) {
    let entries: Map<string, Uint8Array>
    try {
      entries = readZip(bytes)
    } catch {
      return plain
    }
    if (!entries.size) return plain
    let blocked = false
    for (const name of entries.keys()) {
      try {
        const path = name.endsWith('/') ? name.slice(0, -1) : name
        projectParts(path).forEach(projectName)
      } catch { blocked = true }
    }
    const files = Array.from(entries, ([path, file]) => ({ path, size: file.byteLength })).filter(file => !file.path.endsWith('/'))
    return { report: { kind: 'pack', files, suggestion, ...(blocked && { blocked }) }, archive: { entries } }
  }
  return plain
}
