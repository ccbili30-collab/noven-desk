/** Preserve the assistant's actual opening words. Never include an unfinished URL or pieces of code. */
export function spokenText(message: string) {
  return message
    .replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
    .replace(/(\*\*|__|\x60)/g, '')
    .trim()
}
export function firstSentence(message: string) {
  const plain = spokenText(message)
  const line = plain
    .split(/[\r\n]/)[0]
    ?.replace(/^\s*(?:#{1,6}|[-*])\s+/, '')
    .trim()
  if (!line || /^(?:https?:|[|<>/{[])/i.test(line)) return ''
  const sentence = line.match(/^.*?(?:[。！？]|[.!?](?:\s|$))/u)?.[0]?.trim() ?? line
  const letters = Array.from(sentence)
  if (letters.length <= 44) return sentence
  const beginning = letters.slice(0, 43).join('')
  const pause = Math.max(beginning.lastIndexOf('，'), beginning.lastIndexOf(', '))
  return (pause >= 12 ? beginning.slice(0, pause) : beginning).trimEnd() + '…'
}
