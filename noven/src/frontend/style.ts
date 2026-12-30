import { ACTION_CSS } from './styles/actions.ts'
/**
 * Noven product stylesheet assembler, injected once per document load.
 * The core sheet loads with the shell. Optional page and settings styles load on demand.
 * @module noven-shell/client/style
 */
import { TOKENS_CSS } from './styles/tokens.ts'
import { PAGES_CSS } from './styles/pages.ts'
import { WORKBENCH_SHELL_CSS } from './styles/workbench-shell.ts'
import { IDE_LAYOUT_CSS } from './styles/ide-layout.ts'
import { SPATIAL_MOTION_CSS } from './motion/spatial-motion.ts'

const CSS = [
  TOKENS_CSS,
  ACTION_CSS,
  SPATIAL_MOTION_CSS,
  PAGES_CSS,
  WORKBENCH_SHELL_CSS,
  IDE_LAYOUT_CSS,
  '',
].join('\n')

/** Inject a module-scoped stylesheet lazily once when its async chunk loads. */
export function injectLazyStyle(id: string, css: string): void {
  if (typeof document === 'undefined') return
  const domId = `noven-lazy-${id}`
  const el = document.getElementById(domId) ?? document.head.appendChild(
    Object.assign(document.createElement('style'), { id: domId }),
  )
  if (el.textContent !== css) el.textContent = css
}

/** Inject the Noven stylesheet once per document. */
export function injectNovenStyles(): void {
  if (typeof document === 'undefined') return
  if (document.documentElement.dataset.platform === undefined) {
    document.documentElement.dataset.chromePlatform = 'darwin'
  }
  document.documentElement.dataset.novenShell = 'true'
  const el = document.getElementById('noven-shell-css') ?? document.head.appendChild(
    Object.assign(document.createElement('style'), { id: 'noven-shell-css' }),
  )
  // Always refresh the payload: bundle hot-swaps otherwise keep the stale
  // sheet and newly added selectors render with raw platform chrome.
  if (el.textContent !== CSS) el.textContent = CSS
}
