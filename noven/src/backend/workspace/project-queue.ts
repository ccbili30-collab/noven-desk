import { withStorageQueue } from 'noven-ledger'

// A project cannot be registered or detached between validating a target and starting a process
// or removing its worktree. Reads, terminal control and output never need this queue.
export function withProjectRegistration<T>(action: () => Promise<T>) {
  return withStorageQueue('projects:registration', action)
}
