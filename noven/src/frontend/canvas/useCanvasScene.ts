/**
 * [设计意图] 房间、展开中的原件与配乐都跟着用户眼前的桌面。每一层只订阅自己的
 * 原件，画面和音乐分别继承，移走一个文件不会掀走底下的房间。让天幕与封面留在原位。
 */
import { useLayoutEffect, type RefObject } from 'react'
import type { DocumentOwner } from 'noven-ledger/document-client'
import { paintScene, useAppearance } from '../appearance.tsx'
import { useCanvasLocation } from './navigation.ts'

/** @returns Only owners that match the selected conversation and physical work. */
export function useCanvasScene(session?: DocumentOwner) {
  const where = useCanvasLocation(session)
  const base = useAppearance(session)
  const room = useAppearance(where?.roomId ? session : undefined, where?.room, where?.roomId)
  const file = useAppearance(where?.fileId ? session : undefined, where?.file, where?.fileId)
  return { where, base, room, file }
}

/** The frame always stays mounted under a focused work. */
export function useCanvasBackground(frame: RefObject<HTMLIFrameElement>, ready: boolean, session: DocumentOwner) {
  const { base, room } = useCanvasScene(session)
  const view = room?.overrides.tab?.surface ? room : base
  useLayoutEffect(() => {
    const host = frame.current?.parentElement
    const page = frame.current?.contentDocument?.documentElement
    if (!ready || !host || !page || !view) return
    const surface = view.layers.canvas.surface
    if (surface.kind !== 'builtin') page.dataset.novenBackground = surface.kind
    const dispose = paintScene(host, session, surface, view)
    return () => {
      delete page.dataset.novenBackground
      dispose()
    }
  }, [frame, ready, session, view])
}

/** The sheet owns its own surface only if explicitly decorated. */
export function useFileBackground(panel: RefObject<HTMLDivElement>, session: DocumentOwner, path?: string) {
  const where = useCanvasLocation(session)
  const id = path && path === where?.file ? where.fileId : undefined
  const view = useAppearance(id ? session : undefined, path, id)
  useLayoutEffect(() => {
    const surface = view?.overrides.tab?.surface
    if (panel.current && view && surface) return paintScene(panel.current, session, surface, view)
  }, [panel, session, view])
}
