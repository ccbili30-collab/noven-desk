import type { IncomingMessage } from 'node:http'

/** The project service supplies identity and validates direct frame reads. No model or session is required. */
export interface WorkHost {
  readonly root: object
  readonly desktopFrame?: boolean
  readonly trashItem: (path: string) => Promise<void>
  readonly get?: (name: string) => unknown
  admit(request: IncomingMessage): { rejection: 401 | 403 } | { accepted: true }
}
