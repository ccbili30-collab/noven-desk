import { useLayoutEffect, useRef } from 'react'
import { asset } from '../art.ts'
import {command} from '../ui/action-locales.ts'
import { Button, glyph } from '../ui/primitives.tsx'
import { ActionButton } from '../ui/Actions.tsx'
import type { ShellT } from '../locales.ts'
import { RoomEntrances } from '../ui/RoomEntrances.tsx'
import type { WorldEntry } from './WorldEntry.tsx'
import './start.css'

interface StartProps {
  entry: WorldEntry
  t: ShellT
  resume: boolean
  bring?: (()=>void) | undefined
}

/** When the only saved work is elsewhere, offer actual destinations without reconnecting unasked. */
export function StartPage({ t, resume, bring, entry }: StartProps) {
  const page = useRef<HTMLElement>(null)
  useLayoutEffect(() => { if(!resume)page.current?.focus() }, [resume])
  return <section className="nv-start" ref={page} tabIndex={-1} aria-labelledby="nv-start-title">
    <div className="nv-start-landscape" aria-hidden="true">
      <img src={asset('first-afternoon.png')} alt="" fetchPriority="high"/>
    </div>
    <section className="nv-start-left">
      <div className="nv-start-actions">
        <header className="nv-start-head">
          <span className="nv-start-bar" aria-hidden="true"/>
          <h1 id="nv-start-title">{t(resume?'create.resume':'create.begin')}</h1>
        </header>
        {resume?<div className="nv-start-recent">
          {entry.shelf.places.slice(0,3).map(place=><Button key={place.key} variant="plain"
            onClick={()=>entry.room?.shelfAction({kind:'remote-place',key:place.key})}>
            {glyph('globe',18)}<strong>{place.title}</strong><small>{place.server}</small>{glyph('right',16)}
          </Button>)}
          {entry.shelf.bots.slice(0,3).map(bot=><Button key={bot.key} variant="plain"
            onClick={()=>entry.room?.shelfAction({kind:'bot',key:bot.key})}>
            {glyph('assistant',18)}<strong>{bot.label}</strong><small>{t('create.bots')}</small>{glyph('right',16)}
          </Button>)}
        </div>:<RoomEntrances t={t} create={()=>entry.change('project')} configure={entry.bot} entry={entry}/>}
        {!resume && <div className="nv-start-next">
          <p className="nv-start-hint" id="nv-start-later">
            {entry?.allowDrop && entry.browse?<>
              <Button variant="plain" type="button" className="nv-quick-open" onClick={entry.desk.openProjectFolder}>{t('create.quickOpen')}</Button>
              {t('create.dropHint')}
            </>:t('create.later')}
          </p>
          {bring && <ActionButton action="bringConversations" hit={36} className="nv-start-bring" caption={command('bringConversations').label} onClick={bring}/>}
        </div>}
      </div>
    </section>
  </section>
}
