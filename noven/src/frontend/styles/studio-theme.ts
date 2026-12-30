import { subscribeNovenColorScheme } from '../editor-theme.ts'
import { getDisplayPrefs, subscribeDisplayPreferences } from '../palettes.ts'
import { readDeskTheme } from './desk-theme.ts'

// Only computed colors cross the authenticated channel. Project imagery and paths stay in the desk.
export function shareStudioTheme(port: MessagePort) {
  let last = ''
  function update() {
    const { tokens, dark } = readDeskTheme()
    const palette = {
      dark,
      softenAccents: getDisplayPrefs().softenAccents,
      paper: tokens['--nv-surface'],
      ink: tokens['--nv-primary-text'],
      detail: tokens['--nv-secondary-text'],
      accent: tokens['--nv-accent'],
      onAccent: tokens['--nv-on-accent'],
      deep: tokens['--nv-accent-deep'],
      soft: tokens['--nv-accent-soft'],
      line: tokens['--nv-divider'],
    }
    const next = JSON.stringify(palette)
    if (next === last) return
    last = next
    port.postMessage({ kind: 'palette', palette })
  }
  const stopTheme = subscribeNovenColorScheme(update)
  const stopColor = subscribeDisplayPreferences(update)
  update()
  return () => { stopTheme(); stopColor() }
}
