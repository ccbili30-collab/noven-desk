import type { EngineeringAction, Recipe, TerminalAction } from 'noven-protocol'

import { labels as l } from './locales.ts'

export const recipeLabel = (item: Pick<Recipe, 'id' | 'label'>) => item.label ? l[item.id] + ' · ' + item.label : l[item.id]

type PreviewSource = { file: string; changedAt?: number } | { run: string }
type PreviewHost = (root: string) => ((source: PreviewSource, tree?: string) => boolean) | undefined
let showWindow: PreviewHost | undefined
/** Only the active local project can offer an interactive preview from a context menu. */
export function previewFor(root: string) {
  return showWindow?.(root)
}
export function connectPreview(host: PreviewHost) {
  showWindow = host
  return () => { if (showWindow === host) showWindow = undefined }
}
export async function openPreview(api: Call, id: string, root: string, tree?: string, close?: () => void) {
  if (tree && previewFor(root)?.({run:id},tree)) {
    close?.()
    return
  }
  const { url } = await api<{ url: string }>({ op: 'preview', id })
  window.open(url, '_blank', 'noopener,noreferrer')
}

export type Call = <T>(action: EngineeringAction | TerminalAction, signal?: AbortSignal) => Promise<T>
export function client(root: string): Call {
  return async (action, signal) => {
    let key: string | null = null
    try { key = sessionStorage.getItem('noven.engineering') } catch {}
    if (!key) throw new Error('access')
    const reply = await fetch('api/engineering', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Noven-Engineering': key },
      body: JSON.stringify({ root, ...action }), signal: signal ?? null,
    })
    if (reply.status === 401 || (reply.status === 403 && !reply.headers.has('Content-Type'))) throw new Error('access')
    const data = await reply.json()
    if (!reply.ok) throw new Error(data.error)
    return data
  }
}
