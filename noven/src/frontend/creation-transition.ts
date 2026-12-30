/**
 * Creation-surface View Transition choreography.
 * @module noven-shell/client/creation-transition
 */
type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void> }
}

const SCENE_ATTR = 'data-create-scene'
const nextTick = (): Promise<void> => new Promise(r => { setTimeout(r, 16) })

async function runScene(
  scene: string,
  namedBefore: readonly (readonly [HTMLElement | null, string])[],
  commit: () => Promise<boolean>,
  onLanded: () => Promise<HTMLElement[]>,
): Promise<boolean> {
  const doc = document as ViewTransitionDocument
  if (doc.startViewTransition === undefined || matchMedia('(prefers-reduced-motion: reduce)').matches) return commit()
  for (const [el, name] of namedBefore) if (el !== null) el.style.viewTransitionName = name
  const landed: HTMLElement[] = []
  let result = false
  const root = document.documentElement
  root.setAttribute(SCENE_ATTR, scene)
  const transition = doc.startViewTransition(async () => {
    try { result = await commit() } catch (err: unknown) { console.warn(`noven-shell: ${scene} scene commit failed:`, err); return }
    if (result) landed.push(...await onLanded())
  })
  await transition.finished.catch(() => undefined)
  if (root.getAttribute(SCENE_ATTR) === scene) root.removeAttribute(SCENE_ATTR)
  for (const [el] of namedBefore) if (el !== null) el.style.viewTransitionName = ''
  for (const el of landed) el.style.viewTransitionName = ''
  return result
}

export function enterConversationScene(commit: () => Promise<boolean>): Promise<boolean> {
  return runScene('conversation', [
    [document.querySelector<HTMLElement>('.nv-create-page'), 'noven-create-page'],
    [document.querySelector<HTMLElement>('.nv-create-hero [data-composer-card]'), 'noven-create-composer'],
    [document.querySelector<HTMLElement>('.nv-create-intro'), 'noven-create-intro'],
    [document.querySelector<HTMLElement>('.nv-create-paths'), 'noven-create-paths'],
  ], commit, async () => {
    for (let f = 0; f < 90; f += 1) {
      await nextTick()
      const el = document.querySelector<HTMLElement>('[data-center-col] [data-conversation-region="chat"] [data-composer-card]')
      if (el !== null) { el.style.viewTransitionName = 'noven-create-composer'; return [el] }
    }
    return []
  })
}

const IDE_REGIONS = [
  ['[data-sidebar-right-panel]', 'noven-ide-drawer'],
  ['.nv-canvas', 'noven-ide-canvas'],
  ['[data-conversation-region="chat"]', 'noven-ide-chat'],
] as const

export function enterHandcraftScene(source: HTMLElement, commit: () => Promise<boolean>): Promise<boolean> {
  return runScene('handcraft', [
    [document.querySelector<HTMLElement>('.nv-create-page'), 'noven-create-page'],
    [source, 'noven-handcraft-seed'],
  ], commit, async () => {
    const found: HTMLElement[] = []
    for (let f = 0; f < 90 && found.length < 2; f += 1) {
      await nextTick()
      for (const [sel, name] of IDE_REGIONS) {
        if (found.some(e => e.style.viewTransitionName === name)) continue
        const el = document.querySelector<HTMLElement>(sel)
        if (el !== null && el.style.viewTransitionName === '') { el.style.viewTransitionName = name; found.push(el) }
      }
    }
    return found
  })
}
