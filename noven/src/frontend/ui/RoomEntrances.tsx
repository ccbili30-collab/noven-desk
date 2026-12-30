import { deskLamp } from '../../controls/icons/markup.ts'
import { Button, glyph } from './primitives.tsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { SplitSurface } from '../motion/SplitSurface.tsx'
import { bindRoomEntrances } from '../motion/room-entrances.ts'
import type { ShellT } from '../locales.ts'
import { WorldForm, type WorldEntry } from '../pages/WorldEntry.tsx'
import './room-entrances.css'

interface RoomEntrancesProps {
  entry?: WorldEntry | undefined
  t: ShellT
  create(): void
  configure(): void
}

/** 门与灯共用地面，只有点击才会触发对应操作。 */
export function RoomEntrances({ t, create, configure, entry }: RoomEntrancesProps) {
  const root = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => bindRoomEntrances(root.current!), [])
  const [hover,over]=useState(false)
  const making = entry && ['name','project','path'].includes(entry.step ?? '')
  const project = <Button variant="plain" type="button" className="sq-tile sq-create" aria-expanded={!!making} onClick={create}
      data-ready={hover||undefined}
      onDragOver={event=>{
        if(!entry?.allowDrop || !event.dataTransfer.types.includes('Files'))return
        event.preventDefault()
        event.dataTransfer.dropEffect='copy'
        over(true)
      }}
      onDragLeave={event=>{if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))over(false)}}
      onDrop={event=>{
        over(false)
        if(!entry?.allowDrop || !event.nativeEvent.isTrusted)return
        const data=event.dataTransfer
        event.preventDefault()
        const first=Array.from(data.items).find(item=>item.kind==='file')
        void entry.dropped(data.files.length===1 && first?.webkitGetAsEntry()?.isDirectory?data.files[0]:undefined)
      }}>
      <span className="sq-stage door-stage" aria-hidden="true">
        <span className="door-floor"></span>
        <svg className="door-spill" width="74" height="21">
          <defs><linearGradient id="nv-door-ray" x2="0" y2="1">
            <stop stopColor="var(--nv-accent-soft)" stopOpacity=".9"/>
            <stop offset="1" stopColor="var(--nv-accent-soft)" stopOpacity="0"/>
          </linearGradient></defs>
          <path data-beam="" fill="url(#nv-door-ray)"/>
        </svg>
        <span className="door-portal">
          <span className="door-interior">
            <svg className="door-room-svg" viewBox="0 0 80 96" fill="none">
              <rect x="0" y="81" width="80" height="15" fill="var(--nv-accent-soft)" fillOpacity="0.72"/>
              <line x1="0" y1="81" x2="80" y2="81" stroke="var(--nv-accent-deep)" strokeWidth="1" strokeOpacity="0.34"/>
              <rect x="14" y="18" width="21" height="15" rx="2.5" fill="var(--nv-accent-soft)" stroke="var(--nv-accent-deep)" strokeWidth="1.2"/>
              <path d="M18.5 24h11M18.5 28h7" stroke="var(--nv-accent-deep)" strokeWidth="1.15" strokeLinecap="round"/>
              <rect x="42" y="15" width="21" height="23" rx="2.8" fill="var(--nv-accent)" fillOpacity="0.24" stroke="var(--nv-accent-deep)" strokeWidth="1.25"/>
              <circle cx="52.5" cy="24" r="2.8" fill="var(--nv-accent-deep)"/>
              <path d="M47 32.5c1.4-2.5 9.6-2.5 11 0" stroke="var(--nv-accent-deep)" strokeWidth="1.2" strokeLinecap="round"/>
              <path d="M14 65h52" stroke="var(--nv-ink)" strokeWidth="1.6" strokeLinecap="round"/>
              <path d="M21 65v18M59 65v18" stroke="var(--nv-ink)" strokeWidth="1.45" strokeLinecap="round" strokeOpacity="0.72"/>
              <rect x="26" y="56.5" width="22" height="8.5" rx="1.8" fill="var(--nv-accent)" fillOpacity="0.32" stroke="var(--nv-accent-deep)" strokeWidth="1.15"/>
              <path d="M56 65v-8m0 0c-3.2-.4-4.2-3.4-2-5.2 2.4.8 3.2 2.8 2 5.2Zm0 0c3-.6 4.2-2.8 2.4-4.6-2 .6-2.8 2.4-2.4 4.6Z" stroke="var(--nv-accent-deep)" strokeWidth="1.2" strokeLinejoin="round"/>
            </svg>
          </span>
          <span className="door-leaf">
            <span className="door-panel"></span>
            <span className="door-panel"></span>
            <span className="door-knob"></span>
          </span>
        </span>
      </span>

      <span className="sq-foot">
        <span className="sq-label">{t('me.project.dialog.title')}</span>
        <span className="sq-arrow" aria-hidden="true">
          {glyph('arrow')}
        </span>
      </span>
    </Button>

  return <span className="room-squares" ref={root} data-entry-zone="">
    <SplitSurface source={project} vertical open={entry?.step==='project'}
      enabled={!!entry && entry.canOpenFolder} forwarded={!!making && entry?.step!=='project'}
      activate={create} options={making && <WorldForm entry={entry} square/>}
      preview={[<>{glyph('newProject',17)}{t('create.project')}</>,<>{glyph('folder',17)}{t('create.openHere')}</>]}/>
    <Button variant="plain" type="button" className="sq-tile sq-agent" aria-describedby="nv-start-later" onClick={configure}>
      <span className="sq-stage" aria-hidden="true">
        <svg className="corner-svg" viewBox="0 0 168 134" preserveAspectRatio="xMidYMax meet" fill="none">
          <g dangerouslySetInnerHTML={{__html: deskLamp}}/>
          <circle data-tip="" cx="57" cy="65" r="1.8"/>
        </svg>
      </span>

      <span className="sq-foot">
        <span className="sq-label">{t(entry?.room?'create.bot':'create.configure')}</span>
        <span className="sq-arrow" aria-hidden="true">
          {glyph('right')}
        </span>
      </span>
    </Button>
  </span>
}
