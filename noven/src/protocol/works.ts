/** Project addresses and file identities are independent of the active executor. */
export type DocumentOwner = string | { readonly root: string; readonly sessionId?: string | undefined }

export interface DocumentChange {
  /** One-use request for a conditional canvas save. Never part of document content. */
  readonly placement?: string
  readonly content: string
  readonly base: string | null
  readonly fileId?: string
}

// The host returns this only after the write. A conflict or a CLI transcript cannot serve as proof.
export interface DocumentReceipt {
  readonly ok: true
  readonly bytes: number
  readonly fileId?: string | undefined
}

/** Selection or explicit attachment captured when the user submits a request. */
export interface WorkspaceReference {
  readonly kind: 'selection' | 'reference'
  readonly label: string
  readonly root: string
  readonly room?: string
  readonly viewId?: string
  readonly roomId?: string
  readonly targetId?: string
  readonly desk?: string
  readonly deskId?: string
  readonly stickerId?: string
  readonly path?: string
  readonly folder?: boolean
  readonly fileId?: string
  readonly url?: string
  readonly unavailable?: boolean
  readonly cardId?: string
  readonly characterId?: string
  readonly moduleId?: string
}
