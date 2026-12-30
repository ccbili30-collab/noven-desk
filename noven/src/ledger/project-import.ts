/**
 * Shared import preview and placement receipts for the project tree.
 * File data stays with the caller until the destination is confirmed.
 */
export const IMPORT_BODY_LIMIT = 64 * 1024 * 1024
/** Maximum decoded file size allowed by the import request budget. */
export const IMPORT_FILE_LIMIT = Math.floor(IMPORT_BODY_LIMIT / 4) * 3

interface ReportFile { readonly path: string; readonly size: number }

/** Preview contains ordinary files or a single archive with its relative paths. */
export interface ImportReport {
  readonly kind: 'pack' | 'file'
  readonly files: readonly ReportFile[]
  /** 一组文件共用的新目录名，避免拆散网页和它的素材。 */
  readonly suggestion: string
  readonly blocked?: boolean
}

/** Actual project-relative destination of a completed import. */
export interface ImportLanded { readonly fileId?: string; readonly type: 'file' | 'folder'; readonly name: string; readonly path: string }
