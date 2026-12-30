import { withProjectLock } from 'noven-ledger'
import type { Checkout, EngineeringScope } from 'noven-protocol'
import type { WorkHost } from 'noven-host'
import { noteMove } from './tracked-sources.ts'
import { target } from './git.ts'
import { allowedPath, readSource } from './source-index.ts'
import { discardSource, moveSource, slot, stale, writeText, type Writer } from './source-mutations.ts'
import { EngineeringError } from './native.ts'

/** Short edits are shown in full. Clearly mark omitted lines and the extent of a long replacement. */
export function editSummary(before: string, after: string) {
  if (before === after) return '内容未改变'
  const left = before.split('\n')
  const right = after.split('\n')
  let line = 0
  while (left[line] === right[line]) line++
  while (left.length > line && right.length > line && left.at(-1) === right.at(-1)) {
    left.pop()
    right.pop()
  }
  const a = left.slice(line),
    b = right.slice(line)
  let column = 0
  if (a[0] && b[0]) while (a[0][column] === b[0][column]) column++
  const excerpt = (rows: string[], sign: string) => {
    const result = rows.slice(0, 3).map((value, index) => {
      const offset = index ? 0 : Math.max(0, column - 64)
      const snippet = value.slice(offset, offset + 180).replaceAll('\r', '␍')
      return sign + ' ' + (offset ? '…' : '') + snippet + (offset + 180 < value.length ? '…' : '')
    })
    if (rows.length > 3) result.push(sign + ' …另有 ' + (rows.length - 3) + ' 行')
    return result
  }
  const range = a.length > 1 ? '第 ' + (line + 1) + ' 至 ' + left.length + ' 行' : '第 ' + (line + 1) + ' 行'
  return [range, ...excerpt(a, '-'), ...excerpt(b, '+')].join('\n')
}

export const editActions = new Set(['save', 'replace', 'create', 'rename', 'delete'])

function validText(value: unknown, limit = 128 * 1024): asserts value is string {
  if (typeof value !== 'string' || !value.isWellFormed() || value.includes('\0') || Buffer.byteLength(value) > limit)
    throw new EngineeringError('invalid')
}

function edited(original: string, body: Record<string, unknown>) {
  if (body.action === 'save') {
    validText(original)
    validText(body.content)
    if (original === body.content) throw new EngineeringError('unchanged')
    return body.content
  }
  const { before, after } = body
  validText(before)
  validText(after)
  const index = original.indexOf(before)
  if (!before || before === after || index < 0 || original.indexOf(before, index + 1) !== -1)
    throw new EngineeringError('ambiguous')
  const text = original.slice(0, index) + after + original.slice(index + before.length)
  validText(text, 256 * 1024)
  return text
}

async function proposal(tree: Checkout, body: Record<string, unknown>) {
  const { action, content } = body
  if (tree.kind !== 'managed' || tree.locked || !editActions.has(String(action))) throw new EngineeringError('invalid')
  const path = await allowedPath(tree, body.path)
  const where = '副本 ' + tree.branch + ' 中的 ' + path
  if (action === 'create') {
    validText(content)
    const place = await slot(tree.path, path)
    if (place.file) stale()
    return {
      title: '新建文件 · ' + where,
      detail: editSummary('', content),
      path,
      apply: (writer: Writer) => writeText(writer, place, content, 0o600),
    }
  }
  const { place, source, version } = await readSource(tree, path)
  if (version !== body.version) stale()
  if (action === 'rename') {
    const to = await allowedPath(tree, body.to)
    const dest = await slot(tree.path, to)
    if (dest.file) stale()
    return {
      title: '移动 ' + where + ' → ' + to,
      detail: '',
      path: to,
      apply: async (writer: Writer) => {
        await noteMove(tree.id, source.fileId, path)
        await moveSource(writer, place, dest)
      },
    }
  }
  if (action === 'delete') {
    return {
      title: '移入废纸篓 · ' + where,
      detail: editSummary(source.content, ''),
      path,
      apply: (writer: Writer) => discardSource(writer, place),
    }
  }
  const text = edited(source.content, body)
  return {
    title: '修改' + where,
    detail: editSummary(source.content, text),
    path,
    apply: (writer: Writer) => writeText(writer, place, text),
  }
}

/** Approval freezes the exact edit, never just the operation name. No file or registration lock while prompting. */
export async function proposeEdit(
  host: WorkHost,
  scope: EngineeringScope,
  tree: Checkout,
  body: Record<string, unknown>,
  check: () => void,
) {
  const change = await proposal(tree, body)
  return {
    title: change.title,
    detail: change.detail,
    async commit() {
      return withProjectLock(tree.path, async () => {
        const current = await target(scope.root, tree.id)
        if (
          current.kind !== 'managed' ||
          current.locked ||
          current.head !== tree.head ||
          current.path !== tree.path ||
          current.branch !== tree.branch
        )
          stale()
        await allowedPath(current, body.path)
        if (body.action === 'rename') await allowedPath(current, body.to)
        check()
        const result = await change.apply({ host, check, created: new Map() })
        return { saved: true, path: change.path, ...(typeof result === 'string' && { trashId: result }) }
      })
    },
  }
}
