import { useRef } from 'react'
import { CreateHero } from '../create-hero.tsx'
import { Button, glyph } from '../ui/primitives.tsx'
import type { ShellT } from '../locales.ts'
import { enterHandcraftScene } from '../creation-transition.ts'
import { AuxiliaryFoldButton } from '../chrome.tsx'

interface Props {
  readonly t: ShellT
  readonly onDesk: () => void
  readonly onImport: (file: File) => void
  readonly onAssistant?: (() => void) | undefined
}

/** Keep the current project live. A conversation begins only through the explicit assistant action. */
export function Create({ t, onDesk, onImport, onAssistant }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return <div className="nv-page nv-create-page">
    <div className="nv-create-topbar" data-window-drag>
      <span /><AuxiliaryFoldButton reveal label={t('chrome.expandCanvas')} onClick={onDesk} />
    </div>
    <div className="nv-create-ritual">
      <CreateHero t={t} />
      <div className="nv-create-paths">
        <Button variant="plain" type="button" className="nv-create-path" title={t('create.handcraft.sub')}
          onClick={event => void enterHandcraftScene(event.currentTarget, async () => { onDesk(); return true })}>
          <span className="nv-create-path-icon">{glyph('file', 14)}</span>{t('create.handcraft')}
        </Button>
        <Button variant="plain" type="button" className="nv-create-path" title={t('create.import.sub')} onClick={() => input.current?.click()}>
          <span className="nv-create-path-icon">{glyph('download', 14)}</span>{t('create.import')}
        </Button>
        {onAssistant && <Button variant="plain" type="button" className="nv-create-path" data-create-assistant onClick={onAssistant}>
          <span className="nv-create-path-icon">{glyph('assistant', 14)}</span>{t('create.assistant')}
        </Button>}
        <input ref={input} type="file" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          if (file) onImport(file)
          event.currentTarget.value = ''
        }}/>
      </div>
    </div>
  </div>
}
