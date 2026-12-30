import { useState } from 'react'
import { ActionButton } from '../ui/Actions.tsx'
import { words as t } from './words.ts'

type Context = {
  path: string
  original?: { same: boolean; known: boolean }
  model?: string | undefined
  live?: boolean
}

/** A reference is not a new working directory. Linked conversations keep the
 * location and permissions of their host, even when the project name matches. */
export function WorkingFolder({ path, original, model, live }: Context) {
  const [expanded, show] = useState(false)
  const folder = path.split(/[\\/]/).filter(Boolean).at(-1) || path || t.unknown
  const outside = original && !original.same && original.known
  const label = original ? (expanded ? t.hideLocation : t.showLocation) : (expanded ? t.hideFolder : t.seeFolder)
  const caption = original && !original.known ? t.unknown : outside ? t.otherFolder + ' · ' + folder : folder
  return <>
    {expanded && <div className="nv-original-path">
      <small>{original ? t.location : t.folderHere}</small>
      <code dir="auto">{path}</code>
      {original && <small>{outside && t.cross}{t.rights}</small>}
    </div>}
    <div className="nv-folder-line">
      <ActionButton action={original ? 'location':'folderHere'} className="nv-origin"
        label={label} title={path} aria-expanded={expanded} data-outside={outside || undefined}
        caption={caption} onClick={()=>show(!expanded)}/>
      {model && <small className="nv-model" title={model}>{live?t.thisModel:t.lastModel} · <bdi>{model}</bdi></small>}
    </div>
  </>
}
