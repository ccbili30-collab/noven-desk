/** Ported from stablyai/orca 6c21a7f1, src/main/git/worktrees/creation/worktree-add.ts, checkout-workers-git-args.ts, worktree-base-ref-probe.ts and ../refs/resolution/commit-object-ref.ts. MIT, licenses/Orca.txt. */
import { git } from '../native.ts'



const FULL_GIT_OBJECT_ID_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

export function isFullGitObjectId(value: string): boolean {
  return FULL_GIT_OBJECT_ID_PATTERN.test(value.trim())
}

export function formatWorktreeStartPoint(effectiveBase: string, effectiveBaseOid?: string): string {
  if (effectiveBaseOid) {
    return `${effectiveBaseOid}^{commit}`
  }
  const trimmed = effectiveBase.trim()
  return isFullGitObjectId(trimmed) ? `${trimmed}^{commit}` : effectiveBase
}


const PARALLEL_CHECKOUT_GIT_ARGS = ['-c', 'checkout.workers=4']
async function checkoutWorkersGitArgs(cwd: string) {
  try {
    await git(cwd, ['config', '--get', 'checkout.workers'])
    return []
  } catch (error) {
    return (error as { code?: number }).code === 1 ? PARALLEL_CHECKOUT_GIT_ARGS : []
  }
}

/** Local new branches only. Never refresh a remote or change the source checkout. */
export async function addLocalWorktree(repoPath: string, worktreePath: string, branch: string, oid: string, sparse: boolean, authorize?: () => void) {
  const args = ['worktree', 'add']
  if (sparse) args.push('--no-checkout')
  args.push('--no-track', '-b', branch, worktreePath)
  args.push(formatWorktreeStartPoint(oid))
  const workers = await checkoutWorkersGitArgs(repoPath)
  authorize?.()
  await git(repoPath, [...workers, ...args])
}
