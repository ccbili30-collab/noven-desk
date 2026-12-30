/** The same file kind powers desktop previews and workspace actions. */
export type WorkspaceFileKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'html'
  | 'markdown'
  | 'code'
  | 'office'
  | 'binary'

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif'])
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv'])
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'])
const HTML_EXTS = new Set(['html', 'htm'])
const MD_EXTS = new Set(['md', 'mdx', 'markdown'])
const OFFICE_EXTS = new Set(['doc', 'docx', 'rtf', 'odt'])
const CODE_EXTS = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'json', 'jsonl',
  'css', 'scss', 'less', 'yaml', 'yml', 'toml', 'xml', 'csv',
  'command', 'bat', 'cmd', 'ps1', 'pyw', 'sh', 'bash', 'zsh', 'sql', 'rs', 'go', 'java', 'kt', 'swift',
  'c', 'cc', 'cpp', 'h', 'hpp', 'cs', 'rb', 'php', 'lua', 'gd',
  'glsl', 'wgsl', 'vert', 'frag', 'txt', 'log', 'ini', 'cfg',
  'conf', 'env', 'gitignore', 'dockerignore', 'makefile',
])

/**
 * Extract the extension from the last path component.
 * @param path Project-relative path to the selected entry.
 * @returns Lowercase extension without a dot, or an empty string when absent.
 */
export function fileExtension(path: string): string {
  const base = path.split('/').pop() ?? path
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return ''
  return base.slice(dot + 1).toLowerCase()
}

/**
 * Choose a preview based on an ordinary file's name.
 * @param path Project-relative path to the selected entry.
 * @returns A supported display kind or the binary fallback.
 */
export function classifyWorkspaceFile(path: string): WorkspaceFileKind {
  const ext = fileExtension(path)
  if (IMAGE_EXTS.has(ext)) return 'image'
  if (VIDEO_EXTS.has(ext)) return 'video'
  if (AUDIO_EXTS.has(ext)) return 'audio'
  if (ext === 'pdf') return 'pdf'
  if (HTML_EXTS.has(ext)) return 'html'
  if (OFFICE_EXTS.has(ext)) return 'office'
  if (MD_EXTS.has(ext)) return 'markdown'
  if (CODE_EXTS.has(ext)) return 'code'
  // Extensionless files like Makefile / LICENSE / README fall back to text if named cleanly.
  const base = (path.split('/').pop() ?? '').toLowerCase()
  if (base === 'go.mod' || base === 'makefile' || base === 'dockerfile' || base === 'license' || base === 'readme') return 'code'
  return 'binary'
}

/**
 * Determine whether the text editor can save changes to this kind.
 * @param kind Display kind selected for this file.
 * @returns True for source, markup and plain text handled by the editor.
 */
export function isTextEditableKind(kind: WorkspaceFileKind): boolean {
  return kind === 'markdown' || kind === 'code' || kind === 'html'
}
