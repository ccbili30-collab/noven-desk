/**
 * Derive a compact display name from the first text available to the shelf.
 * Callers keep the original message and all explicit user labels untouched.
 * @param source Generated name or prompt text, possibly including attachment placeholders.
 * @returns A plain-text title, or an empty string for a provider or attachment placeholder.
 */
export function suggestedThreadLabel(source: string | null | undefined): string {
  if (!source) return ''
  const text = source.slice(0,4096)
    .replace(/!\[([^\]\n]*)\]\([^\n)]*\)/gu, ' $1 ')
    .replace(/\[(?:image|video|file|audio|attachment|图片|文件|视频|附件)\s*#?\s*\d+\]/giu,' ')
    .replace(/<image\b[^>]*>\s*<\/image>/giu,' ')
    .replace(/\[([^\]\n]+)\]\([^\n)]*\)/gu,'$1')
    .replace(/^\s*```.*$/gmu,' ')
    .replace(/^\s*(?:#{1,6}|>|[-+*]|\d+\.)\s+/gmu, '')
    .replace(/(\*\*|__|~~|`)([^\n]+?)\1/gu,'$2')
    .replace(/\s+/gu,' ').trim()
  if (/^(?:new chat|new conversation|新对话|新建对话|新会话)$/iu.test(text)) return ''
  return Array.from(text).slice(0,80).join('')
}
