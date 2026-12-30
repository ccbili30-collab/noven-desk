/** The private call token never crosses the browser boundary. */
export type DeskGrant = { session: string; root: string; token: string }
export type DeskIdentity = Omit<DeskGrant, 'token'> & { directoryId: string; turn: string }
export const deskNotice = 'noven-canvas'
export const deskRoute = '/api/noven-spatial/hand'
export type DeskRequest = {
  id: string
  action: 'look' | 'arrange'
  revision?: string
  folder?: string
  /** Request the tucked sticker IDs for the current page. */
  hidden?: true
  theme?: boolean
  preview?: true
  offset?: number
  ops?: unknown[]
}
export type PlacementOutcome = 'stopped' | 'saved' | 'failed'
export type HandoffResult = PlacementOutcome | 'unknown'
export type DeskReply = { id: string; ok: boolean; content: string }
