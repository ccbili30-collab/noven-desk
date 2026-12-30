function lineType(line: string) {
  if (line.startsWith('+')) return 'insert'
  if (line.startsWith('-')) return 'delete'
  if (line.startsWith('@@')) return 'context'
}

export function Diff({ value }: { value: string }) {
  const lines = value.split('\n')
  const hunk = lines.findIndex((line) => line.startsWith('@@ '))
  return (
    <pre tabIndex={0}>
      {lines.slice(Math.max(0, hunk)).map((line, index) => (
        <span key={index} data-line={lineType(line)}>
          {line}
          {'\n'}
        </span>
      ))}
    </pre>
  )
}
