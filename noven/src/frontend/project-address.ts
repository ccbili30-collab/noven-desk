/** A project address shared by files, templates and import. */
export interface ProjectAddr {
  readonly sessionId?: string
  readonly root?: string
}

/** Pin each request to its originating directory, even when a conversation moves. */
export function projectAddress(addr: ProjectAddr): string {
  const params = new URLSearchParams()
  if (addr.sessionId) params.set('session', addr.sessionId)
  if (addr.root || !addr.sessionId) params.set('root', addr.root ?? '')
  return params.toString()
}
