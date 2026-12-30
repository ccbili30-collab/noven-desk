import { randomUUID } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import type { WorkHost } from 'noven-host'
import { insideDirectory, entryInfo, projectDirectoryId, projectPointers, readProjectText, replaceProjectText, resolveAppHome } from 'noven-ledger'
import { addLocalWorktree, isFullGitObjectId } from './orca/worktree-add.ts'
import { retryOnGitLockContention } from './orca/git-lock-contention.ts'
import { checkWorktreeFolder } from './orca/worktree-git-file-link.ts'
import { EngineeringError, git } from './native.ts'
import { realpath } from 'node:fs/promises'
import type { Checkout, EngineeringCatalog, TerminalRun } from 'noven-protocol'
import { indexTracked, forgetTracked } from './tracked-sources.ts'
import { recipes } from './recipes.ts'
import { parseWorktreeList } from './orca/worktree-list.ts'

export async function repository(root: string) {
  try {
    const top = (await git(root, ['rev-parse', '--show-toplevel'])).replace(/\r?\n$/, '')
    // Opening one package must not grant control over sibling directories in a larger repository.
    const directory = await realpath(top)
    return directory === root ? directory : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || /not a git repository/.test((error as { stderr?: string }).stderr ?? '')) return null
    throw new EngineeringError('repository')
  }
}

export async function catalog(root: string, discover = true): Promise<EngineeringCatalog> {
  const id = await projectDirectoryId(root)
  if (!id) throw new EngineeringError('project', 403)
  const top = await repository(root)
  const project: Checkout = { id, kind: 'project', path: root, head: '', branch: '', locked: false, missing: false }
  const trees = [project]
  if (top) {
    const { owned } = await records(id)
    const rows = parseWorktreeList(await git(top, ['worktree', 'list', '--porcelain', '-z']), { nulDelimited: true })
    for (const row of rows) {
      if (row.isBare) continue
      const path = resolve(row.path)
      const branch = row.branch.replace(/^refs\/heads\//, '')
      const head = /^0+$/.test(row.head) ? '' : row.head
      if (path === top) {
        Object.assign(project, { branch, head, locked: !!row.locked })
      } else {
        const owner = !row.isMainWorktree && !row.prunable && owned.find(r => r.path === path)
        const proof = owner && await identify(path).catch(() => undefined)
        const sameTree = owner && proof && proof.directory === owner.directory && proof.admin === owner.admin
        // A different branch revokes mutation rights, but the same directory must retain its running terminals.
        const managed = sameTree && owner.branch === branch
        trees.push({
          kind: managed ? 'managed' : 'external', id: sameTree ? proof.directory : path,
          ...(managed && { base: owner.base, sourceBranch: owner.sourceBranch }), path, branch, head, locked: !!row.locked, missing: !!row.prunable,
        })
      }
    }
  }
  if (discover) await Promise.all(trees.map(async tree => {
    if (tree.kind !== 'external') Object.assign(tree, await recipes(tree.path))
  }))
  return { repository: top, trees }
}

interface Ownership {
  path: string
  branch: string
  directory: string
  admin: string
  base: string
  sourceBranch?: string
}

// [设计意图] Git 列出所有副本，但只有本项目亲自创建且双向登记仍匹配的目录可操作。
// 权属留在诺文私有资料库。同名重建、换分支、断链或本地记录丢失时仅展示，不接管。
async function records(id: string) {
  const path = join(resolveAppHome(), 'checkouts-' + id + '.json')
  const before = await readProjectText(path)
  const owned: Ownership[] = before ? JSON.parse(before) : []
  return { owned, save: () => replaceProjectText(path, before, JSON.stringify(owned)) }
}

async function identify(path: string) {
  if (await realpath(path) !== path) return
  const file = await checkWorktreeFolder(path)
  if (file.state !== 'present' || !file.link) return
  const adminPath = await realpath(resolve(path, file.link))
  const back = (await readProjectText(join(adminPath, 'gitdir')))?.replace(/\r?\n$/, '')
  if (!back || resolve(adminPath, back) !== join(path, '.git')) return
  const directory = await projectDirectoryId(path)
  const admin = await projectDirectoryId(adminPath)
  if (directory && admin) return { directory, admin, adminPath }
}

// Verify the original directory and branch on input, without starting Git on every keystroke.
export async function inputAllowed(owner: string, run: TerminalRun) {
  if (owner === run.tree) return await projectDirectoryId(run.cwd) === owner
  const row = (await records(owner)).owned.find(record =>
    record.directory === run.tree && record.path === run.cwd && record.branch === run.branch)
  if (!row) return false
  const proof = await identify(run.cwd)
  if (!proof || proof.admin !== row.admin || proof.directory !== row.directory) return false
  const head = await readProjectText(join(proof.adminPath, 'HEAD'))
  return head?.trimEnd() === 'ref: refs/heads/' + row.branch
}

async function config(root: string, key: string) {
  try { return (await git(root, ['config', '--bool', '--get', key])).trim() === 'true' }
  catch (error) { if ((error as { code?: number }).code === 1) return false; throw error }
}

export async function add(root: string, branch: unknown, base: unknown, authorize?: () => void) {
  if (typeof branch !== 'string' || branch.length > 100 || !/^[\p{L}\p{N}][\p{L}\p{N}._/-]*$/u.test(branch)
      || typeof base !== 'string' || !isFullGitObjectId(base)) throw new EngineeringError('branch', 400)
  const current = await catalog(root, false)
  const source = current.trees[0]!
  const top = current.repository
  if (!top || !source.head || source.head !== base) throw new EngineeringError('base')
  await git(top, ['check-ref-format', '--branch', branch]).catch(() => { throw new EngineeringError('branch', 400) })
  const path = join(dirname(top), 'noven-' + branch.replaceAll('/', '-').slice(0, 36) + '-' + randomUUID().slice(0, 8))
  const index = await records(source.id)
  const sparse = await config(top, 'core.sparseCheckout')
  const cone = sparse && await config(top, 'core.sparseCheckoutCone')
  const patterns = sparse ? (await git(top, ['-c', 'core.quotePath=false', 'sparse-checkout', 'list'])).split('\n').filter(Boolean) : []
  try {
    await addLocalWorktree(top, path, branch, base, sparse, authorize)
  } catch (error) {
    if (error instanceof EngineeringError) throw error
    throw new EngineeringError(/already exists|cannot lock ref/.test((error as { stderr?: string }).stderr ?? '') ? 'exists' : 'add')
  }
  try {
    if (sparse) {
      // Adapted from Orca worktree-sparse-add.ts. Preserve non-cone source layouts too.
      await retryOnGitLockContention(() => {
        authorize?.()
        return git(path, ['sparse-checkout', 'set', cone ? '--cone' : '--no-cone', '--', ...patterns])
      })
      authorize?.()
      await git(path, ['checkout', branch])
    }
    const proof = await identify(path)
    if (!proof) throw new EngineeringError('partial')
    index.owned.push({ admin: proof.admin, directory: proof.directory, path, branch, base, sourceBranch:source.branch })
    await index.save()
    const tree = (await catalog(root)).trees.find(t => t.kind === 'managed' && t.path === path)
    if (tree && tree.head === base) {
      // Identification is optional for repositories too large to list. Never fail an already owned checkout.
      await indexTracked(path,tree.id).catch(()=>undefined)
      return tree
    }
  } catch {
    // A late checkout or ownership failure must not erase a user's new work.
  }
  throw new EngineeringError('partial')
}

/** Re-resolve the checkout from Git and from the pinned private record at every side-effect boundary. */
export async function target(root: string, id: unknown, discover = false) {
  const listing = await catalog(root, false)
  const tree = listing.trees.find(item => item.id === id)
  if (!tree || tree.kind === 'external' || tree.missing) throw new EngineeringError('stale')
  if (discover) Object.assign(tree, await recipes(tree.path))
  return tree
}

// Adapted from Orca worktree-at-risk-local-files.ts and worktree-removal-preflight.ts.
// Even ignored or usually regenerable content may be the author's only copy. Never force.
async function cleanForRemoval(path: string) {
  const ignored = await git(path, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--no-empty-directory'])
  if (ignored) throw new EngineeringError('ignored')
  if (await git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none'])) {
    throw new EngineeringError('changes')
  }
  // Ignore flags can conceal local modifications from status and worktree remove.
  const files = await git(path, ['ls-files', '-v', '-z'])
  for (const line of files.split('\0')) {
    if (/^[a-z] /.test(line) || (line.startsWith('S ') && await entryInfo(join(path, line.slice(2))))) {
      throw new EngineeringError('changes')
    }
  }
}

export async function remove(host: WorkHost, root: string, tree: Checkout, head: unknown) {
  const { id } = tree
  if (tree.kind !== 'managed' || tree.locked || !tree.branch || !tree.head || tree.head !== head) throw new EngineeringError('stale')
  const index = await records((await projectDirectoryId(root))!)
  if ((await projectPointers(host)).some(row => insideDirectory(tree.path, row.root, true))) throw new EngineeringError('mounted')
  await cleanForRemoval(tree.path)
  const latest = await target(root, id)
  if (latest.locked || latest.path !== tree.path || latest.head !== head || latest.branch !== tree.branch) throw new EngineeringError('stale')
  await git(root, ['worktree', 'remove', '--', tree.path]).catch(() => { throw new EngineeringError('remove') })
  const pos = index.owned.findIndex(row => row.directory === id)
  if (pos >= 0) index.owned.splice(pos, 1)
  await index.save()
  await forgetTracked(tree.id).catch(()=>undefined)
  return { removed: true }
}
