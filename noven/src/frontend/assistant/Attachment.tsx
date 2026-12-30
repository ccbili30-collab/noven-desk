import { useEffect, useState } from 'react'
import type { TranscriptEntry } from 'noven-protocol'
import { Button } from '../ui/primitives.tsx'
import { words as t } from './words.ts'

export function Attachment({
  root,
  sessionId,
  file,
}: {
  root: string
  sessionId: string
  file: TranscriptEntry['attachments'][number]
}) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<string>()
  const [failed, setFailed] = useState(false)
  const picture = /^image\/(?:png|gif|jpeg|webp)$/.test(file.mediaType)
  const extension = picture ? '.' + file.mediaType.slice(6) : ''
  const name = file.name?.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_') || t.file + extension
  useEffect(() => {
    if (!open) return
    const signal = new AbortController()
    let url: string | undefined
    setFailed(false)
    void fetch('api/assistants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: signal.signal,
      body: JSON.stringify({ op: 'attachment', root, sessionId, attachmentId: file.id }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(t.lostFile)
        const blob = await response.blob()
        if (!signal.signal.aborted) {
          url = URL.createObjectURL(blob)
          setSource(url)
        }
      })
      .catch(() => {
        if (!signal.signal.aborted) setFailed(true)
      })
    return () => {
      signal.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [root, sessionId, file.id, open])
  return (
    <div className="nv-chat-attachment">
      <Button
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => {
          setSource(undefined)
          setOpen(!open)
        }}
      >
        {name}
      </Button>
      {open && failed && <small>{t.lostFile}</small>}
      {open && source && (
        <a href={source} download={name}>
          {picture && <img src={source} alt={name} />}
          {t.download}
        </a>
      )}
    </div>
  )
}
