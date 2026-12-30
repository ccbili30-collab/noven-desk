/** Plain text stays in the browser's own textarea. Render only the visible line numbers. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useEditorPosition } from '../canvas/editor-position.ts'
import { numberSourceLines } from './source-layout.ts'

interface CodeAreaProps {
  readonly text: string
  readonly onDraft?: (text: string, change: { caret: number; input: string }) => void
  readonly lineNumbers: boolean
  readonly label: string
  readonly positionKey?:string|undefined
}

/** @returns The source editor. Turning the gutter on and off leaves focus and undo history intact. */
export function CodeArea({ text, onDraft, lineNumbers, label, positionKey }: CodeAreaProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLPreElement>(null)
  const selection=useMemo(()=>({
    read:()=>({from:field.current?.selectionStart??0,to:field.current?.selectionEnd??0,size:field.current?.value.length??0}),
    restore:(value:{from:number;to:number})=>field.current?.setSelectionRange(value.from,value.to)
  }),[])
  useEditorPosition(field,positionKey,selection)
  const starts = useMemo(() => {
    const offsets = [0]
    if (lineNumbers) for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) offsets.push(i + 1)
    return offsets
  }, [lineNumbers, text])
  useLayoutEffect(() => {
    if (field.current && gutter.current) return numberSourceLines(field.current, gutter.current, starts)
  }, [starts])
  return (
    <div className="nv-doc-plain-with-lines">
      {lineNumbers && (
        <div className="nv-doc-line-numbers" style={{ minWidth: (String(starts.length).length + 3) + 'ch' }} aria-hidden="true">
          <pre ref={gutter} />
        </div>
      )}
      <textarea ref={field} className="nv-fp-code-area" aria-label={label} value={text} spellCheck={false}
        wrap="soft" readOnly={!onDraft} onChange={e => onDraft?.(e.target.value, {
          caret: e.target.selectionEnd, input: e.nativeEvent instanceof InputEvent ? e.nativeEvent.inputType : '',
        })} />
    </div>
  )
}
