import type { DeskCause } from '../../protocol/desk-issues.ts'

/** Failing a plan has no side effects. Only an actual takeover aborts the gesture. */
export class DeskRefusal extends Error {
  constructor(readonly reason: DeskCause) {
    super(reason)
  }
}
