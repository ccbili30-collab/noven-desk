/**
 * Zero-dependency reactive color-scheme bus for rich document editors.
 *
 * Extracted from `doc-editor.tsx` so the startup shell can bind editor themes
 * without pulling `@blocknote/*` / `@mantine/*` / ProseMirror into the initial bundle.
 * @module noven-shell/client/editor-theme
 */
import { useSyncExternalStore } from 'react'

export type NovenColorScheme = 'light' | 'dark'

let colorScheme: NovenColorScheme = 'light'
const colorSchemeListeners = new Set<() => void>()

export const subscribeNovenColorScheme = (listener: () => void): (() => void) => {
  colorSchemeListeners.add(listener)
  return () => { colorSchemeListeners.delete(listener) }
}

export const readNovenColorScheme = (): NovenColorScheme => colorScheme

export function bindNovenEditorTheme(
  read: () => NovenColorScheme,
  subscribe: (listener: (scheme: NovenColorScheme) => void) => () => void,
): () => void {
  const update = (next: NovenColorScheme): void => {
    if (colorScheme === next) return
    colorScheme = next
    for (const listener of colorSchemeListeners) listener()
  }
  update(read())
  return subscribe(update)
}

export function useNovenColorScheme(): NovenColorScheme {
  return useSyncExternalStore(subscribeNovenColorScheme, readNovenColorScheme)
}
