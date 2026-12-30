import { useEffect, useRef, useState } from 'react'
import { Button } from './Button.tsx'
import { Icon } from './icons/index.tsx'

/** Copy the original source without copying formatting controls or line numbers. */
export function CopyButton({
  text,
  label,
  copied,
  failed,
}: {
  text: string
  label: string
  copied: string
  failed: string
}) {
  const [result, setResult] = useState<'done' | 'failed'>()
  const timer = useRef<number>()
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('done')
    } catch {
      setResult('failed')
    }
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setResult(undefined), 1800)
  }
  const title = result === 'done' ? copied : result ? failed : label
  return (
    <Button size="sm" onMouseDown={e=>e.preventDefault()} title={title} aria-live="polite" aria-label={title} onClick={() => void copy()}>
      {result === 'done' ? (
        <Icon name="check" size={16} />
      ) : result ? (
        failed
      ) : (
        <Icon name="copy" size={16} />
      )}
    </Button>
  )
}
