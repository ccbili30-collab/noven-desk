import { useEffect, type RefObject } from 'react'
import type { WorkspaceUpdates } from '../../spatial-activity.ts'
import type { CanvasInjected } from '../canvas.tsx'
import { pausedByModal } from '../../controls/useModalLayer.ts'
import { refreshAppearance } from '../appearance-data.ts'

/** A mounted document host can still accept navigation when its child desk is frozen. */
export function visibleSurface(element: HTMLElement | null, purpose?: 'placement') {
  if (!element?.getClientRects().length || element.closest('[hidden]')) return false
  const paused = element.closest<HTMLElement>('[inert]')
  return !paused || (purpose === 'placement' && pausedByModal(paused))
}

/** Shortcuts and captures require the actual surface to be exposed as well. */
export function exposedSurface(element: HTMLElement | null) {
  return !!element && visibleSurface(element) && getComputedStyle(element).visibility === 'visible'
}

/**
 * [设计意图] 刷新项目不改变本地所指。现场只能由这次发话的可见桌面回答，
 * 用户离开后，即使网页迟到交回截图，也不能冒充刚才的现场。
 * 请求和回信都带会话与视图号。切换项目、卸载或取消时同时释放监听和在途请求。
 */
export function useLiveWorkspace(iframeRef: RefObject<HTMLIFrameElement>, root: string | undefined,
  sessionId: string | undefined, viewId: string, ready: boolean, reloadAllFromDisk: () => Promise<void>, subscribe: CanvasInjected['onWorkspaceChange']) {
  useEffect(() => {
    if (!ready || !root) return
    let alive = true
    const ac = new AbortController()

    const requestIframeCapture = (
      requestId: string,
      stickerId?: string,
      path?: string,
      region?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
    ): Promise<Record<string, unknown>> => {
      return new Promise((resolveCap) => {
        const win = iframeRef.current?.contentWindow
        if (!win || !exposedSurface(iframeRef.current) || document.hidden) {
          resolveCap({ requestId, ok: false, error: 'Spatial canvas iframe is not mounted' })
          return
        }
        const finish = (result: Record<string, unknown>) => {
          clearTimeout(timer)
          ac.signal.removeEventListener('abort', cancel)
          window.removeEventListener('message', onMsg)
          resolveCap({ ...result, requestId })
        }
        const cancel = () => finish({ ok: false, error: 'Capture cancelled' })
        const timer = setTimeout(() => finish({ ok: false, error: 'Canvas did not reply' }), 6500)
        const onMsg = (ev: MessageEvent) => {
          if (ev.origin !== window.location.origin || ev.source !== win) return
          const d = ev.data as { type?: string; requestId?: string; payload?: Record<string, unknown> } | null
          if (d?.type !== 'NOVEN_SPATIAL_CAPTURE_RESULT' || d.requestId !== requestId) return
          if (!exposedSurface(iframeRef.current) || document.hidden || iframeRef.current?.contentWindow !== win) return cancel()
          finish({ ok: true, ...(d.payload ?? {}) })
        }
        ac.signal.addEventListener('abort', cancel, { once: true })
        window.addEventListener('message', onMsg)
        win.postMessage(
          { type: 'NOVEN_SPATIAL_CAPTURE_LIVE', requestId, stickerId, path, ...(region && { region }) },
          window.location.origin
        )
      })
    }

    let cursor: Pick<WorkspaceUpdates, 'channel' | 'seq'> | undefined
    let pending = false
    let reading = false
    let retry: ReturnType<typeof setTimeout> | undefined

    // Subscribe before reading. A change during a read needs exactly one more pass.
    const refresh = async (channel?: string): Promise<void> => {
      if (!alive || (cursor && channel && channel !== cursor.channel)) return
      pending = true
      if (reading) return
      reading = true
      clearTimeout(retry)
      try {
        while (pending && alive) {
          pending = false
          const query = new URLSearchParams({ projectDir: root, ...(sessionId && { sessionId }), viewId })
          if (cursor) {
            query.set('since', String(cursor.seq))
            query.set('channel', cursor.channel)
          }
          const res = await fetch(`api/noven-spatial/updates?${query}`, { signal: ac.signal, cache: 'no-store' })
          if (!res.ok) throw new Error('Cannot read workspace changes')
          const data = await res.json() as WorkspaceUpdates
          for (const ev of data.events) {
            if (!alive) return
            if (ev.kind === 'appearance') {
              refreshAppearance({ root })
            } else if (ev.kind === 'reload_layout') {
              // First subscription synthesizes a reset even when this project has
              // never changed. The opening listing already includes its layout.
              if (!cursor && data.seq === 0) continue
              refreshAppearance({ root })
              await reloadAllFromDisk()
            } else if (ev.kind === 'ai_active') {
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'NOVEN_SPATIAL_AI_ACTIVE', ops: ev.ops },
                window.location.origin,
              )
            } else if (ev.kind === 'ai_result') {
              await reloadAllFromDisk()
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'NOVEN_SPATIAL_AI_RESULT', result: ev.result },
                window.location.origin,
              )
            } else if (ev.kind === 'capture' && sessionId) {
              if (document.hidden || !exposedSurface(iframeRef.current)) continue
              const payload = await requestIframeCapture(ev.requestId, ev.stickerId, ev.path, ev.region)
              if (!alive) return
              await fetch('api/noven-spatial/capture-reply', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                signal: ac.signal,
                body: JSON.stringify({ ...payload, projectDir: root, sessionId, viewId }),
              }).catch(() => undefined)
            }
          }
          cursor = { channel: data.channel, seq: data.seq }
        }
      } catch {
        if (alive) retry = setTimeout(() => { void refresh() }, 2500)
      } finally {
        reading = false
      }
    }
    const stop = subscribe(channel => {
      if (channel === 'files') void reloadAllFromDisk().catch(() => undefined)
      else void refresh(channel)
    })
    void refresh()
    return () => {
      alive = false
      stop()
      clearTimeout(retry)
      ac.abort()
    }
  }, [iframeRef, root, sessionId, viewId, ready, reloadAllFromDisk, subscribe])

}
