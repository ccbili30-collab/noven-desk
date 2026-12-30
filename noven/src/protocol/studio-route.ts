import type {StudioFile} from './studio-work.d.ts'

/** A location within one published turn. No command, output text or draft crosses the port. */
export type StudioRoute = {
  kind: 'locate'
  token: string
  directoryId: string
  session: string
  turn: string
  at: number
  root: string
  path: string
  origin?: { x: number; y: number }
  /** A verified replacement selects offsets within the matching line, never a prior version from a script. */
  read?: { start: number; end: number; digest: string; match?: {
    offset: number
    length: number
    original?: Pick<StudioFile,'fileId'|'revision'>
  } }
  edit?: { id: string; region: number }
  folder?: boolean | 'either'
  /** Keep the last settled document visible while a tool without a document reports progress. */
  brief?: boolean
  still?: boolean
}
