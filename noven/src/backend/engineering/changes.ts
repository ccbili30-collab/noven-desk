/**
 * [设计意图] 作者从创建副本时的提交看改动，已经提交到副本的内容也应可见。
 * 撤销只接受刚看过、未暂存的普通文本，并先在独立资料库保留恢复副本。
 * 整树强制恢复会覆盖同名原件和未跟踪文件，故仅走中央文稿的原文与身份校验。
 * 文件、分支、权限或原文变化须重新查看，不能用旧按钮覆盖新内容。
 */
import {deskStatePath} from '../../protocol/working-files.ts'
import { createHash } from 'node:crypto'
import { fingerprint, sourceFile } from './source.ts'
import { join } from 'node:path'
import {
  readProjectText, replaceProjectText, resolveAppHome,
  saveDocumentText, withProjectLock,
} from 'noven-ledger'
import type { WorkHost } from 'noven-host'
import type { ChangeList, ChangePatch, Checkout, FileChange } from 'noven-protocol'
import { EngineeringError, git } from './native.ts'
import { parseNulDelimitedNumstat } from './orca/git-line-stats.ts'
import { target } from './git.ts'

export const diffArgs = ['--literal-pathspecs', 'diff', '--relative', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color']
const limit = 256 * 1024
interface Backup { path: string; fileId: string; head: string; text: string; original: string; diff: string }
async function history(tree: Checkout) {
  const file = join(resolveAppHome(), 'restores-' + tree.id + '.json')
  const before = tree.kind === 'managed' ? await readProjectText(file) : null
  const rows: Backup[] = before ? JSON.parse(before) : []
  return { rows, async set(path: string, backup?: Backup) {
    const next = rows.filter(b => b.path !== path)
    if (backup) next.push(backup)
    const data = JSON.stringify(next)
    if (data.length > 8 * 1024 * 1024) throw new EngineeringError('large')
    await replaceProjectText(file, before, data)
  } }
}

export async function changes(tree: Checkout): Promise<ChangeList> {
  const base = tree.base || tree.head
  if (!base) throw new EngineeringError('base')
  const [tracked, untracked, backups] = await Promise.all([
    git(tree.path, [...diffArgs, '--numstat', '-z', base, '--', '.']),
    git(tree.path, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.']),
    history(tree),
  ])
  const files = new Map<string, FileChange>()
  for (const [path, stats] of parseNulDelimitedNumstat(tracked)) files.set(path, { path, ...stats })
  // Ignore only Noven's own untracked desk state. A tracked file or an unknown hidden change remains visible.
  for (const path of untracked.split('\0')) {
    if(!path||deskStatePath(path))continue
    files.set(path, { path, untracked: true })
  }
  for (const row of backups.rows) if (!files.has(row.path) && row.head === tree.head) {
    files.set(row.path, { path: row.path, restorable: true })
  }
  return { base, files: [...files.values()].slice(0, 500), limited: files.size > 500 }
}

function ordinaryPath(path: unknown): asserts path is string {
  if (typeof path !== 'string' || path.includes('\0') || path.includes('\\') ||
      path.split('/').some(part => !part || ['.', '..', '.git'].includes(part.toLowerCase()))) {
    throw new EngineeringError('invalid', 400)
  }
}

export function objectMatches(text: string, oid: string) {
  const hash = createHash(oid.length === 40 ? 'sha1' : 'sha256')
  return hash.update('blob ' + Buffer.byteLength(text) + '\0').update(text).digest('hex') === oid
}

// One limit for display and authorization. A partial diff must never authorize a whole-file write.
export function preview(text: string): ChangePatch {
  const lines = text.slice(0, limit).split('\n')
  return { diff: lines.slice(0, 4000).join('\n'), limited: text.length > limit || lines.length > 4000 }
}

async function review(tree: Checkout, name: string) {
  const base = tree.base || tree.head
  if (!base) throw new EngineeringError('base')
  const text = await git(tree.path, [...diffArgs, '--full-index', base, '--', name])
  const patch = preview(text)
  if (patch.limited) return { patch }
  const loaded = await sourceFile(tree.path, name).catch(() => undefined)
  if (!text && (await git(tree.path, ['--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', name]))) {
    if (loaded) {
      const added = '+' + loaded.content.replaceAll('\n', '\n+')
      return { patch: preview(added) }
    }
    return { patch }
  }
  if (!loaded || tree.kind !== 'managed' || tree.locked || tree.head !== base) return { patch }
  const { file: path, content, fileId } = loaded
  const staged = await git(tree.path, [...diffArgs, '--cached', '--name-only', '-z', base, '--', name])
  if (staged) return { patch }
  const backups = await history(tree)
  let backup: Backup
  if (text) {
    const match = /^index ([a-f0-9]+)\.\.([a-f0-9]+) 100(?:644|755)$/m.exec(text)
    if (!match || !/^@@ -\d+/m.test(text) || !objectMatches(content, match[2]!)) return { patch }
    const original = await git(tree.path, ['cat-file', 'blob', match[1]!])
    if (original.includes('\0') || original.length > limit || !objectMatches(original, match[1]!)) return { patch }
    backup = { path: name, fileId, head: tree.head, text: content, original, diff: text }
    patch.action = 'discard'
  } else {
    const saved = backups.rows.find(b => b.path === name && b.fileId === fileId && b.original === content && b.head === tree.head)
    if (!saved) return { patch }
    Object.assign(patch, preview(saved.diff))
    if (patch.limited) return { patch }
    backup = saved
    patch.action = 'undo'
  }
  patch.token = fingerprint([tree.id, tree.branch, patch.action, backup])
  return { patch, edit: { backup, backups, path, content, fileId } }
}

export async function inspect(tree: Checkout, name: unknown) {
  ordinaryPath(name)
  const list = await changes(tree)
  if (!list.files.some(item => item.path === name)) throw new EngineeringError('staleFile')
  return review(tree, name)
}

export async function restore(host: WorkHost, root: string, tree: Checkout, body: Record<string, unknown>) {
  const name = body.path
  ordinaryPath(name)
  if (tree.kind !== 'managed' || tree.locked) throw new EngineeringError('staleFile')
  return withProjectLock(tree.path, async () => {
    const { patch, edit } = await review(tree, name)
    if (!edit || patch.token !== body.token || patch.action !== body.op) throw new EngineeringError('staleFile')
    const { backup, backups, path, content, fileId } = edit
    const discard = patch.action === 'discard'
    if (discard) await backups.set(name, backup)
    const latest = await target(root, tree.id)
    if (latest.head !== tree.head || latest.locked || latest.path !== tree.path) throw new EngineeringError('staleFile')
    try {
      await saveDocumentText(tree.path, path, content, discard ? backup.original : backup.text, fileId, host)
    } catch { throw new EngineeringError('staleFile') }
    if (!discard) await backups.set(name)
    return { ok: true }
  })
}
