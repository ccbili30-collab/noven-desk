/** Exclusive creation for both the file tree and the canvas. */
import { basename, extname, join } from 'node:path'
import { invalidEntry, occupiedEntry, projectName, replaceProjectText, suffixedName, type AuthorizePublication } from 'noven-ledger'

function contents(name: string, kind: unknown, text: unknown) {
  const ext = extname(name).toLowerCase()
  const note = kind === 'note' && ext === '.md'
  const page = (kind === 'page' || kind === 'blank') && ext === '.html'
  if (kind !== 'text' && !note && !page) throw invalidEntry('Invalid new document type')
  // An explicit body is the complete original. Only an omitted body requests a template.
  if (text !== undefined || kind === 'text') {
    if (typeof text !== 'string' || text.includes('\0')) throw invalidEntry('Invalid document contents')
    return text
  }
  const title = basename(name, extname(name))
  if (note) return '# ' + title + '\n\n'
  const escaped = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const body = kind === 'page' ? '<main><h1>' + escaped + '</h1></main>' : ''
  return '<!doctype html>\n<html lang="zh">\n<head><meta charset="utf-8"><title>' + escaped + '</title></head>\n<body>\n' + body + '</body>\n</html>\n'
}

/**
 * [设计意图] 同名新建只分配空名。名称和初始正文在同一个项目动作里确定。
 * 保留原来的数字后缀，用独占写入处理其他程序同时创建原件的情况。
 * 仅在目标确已占用时尝试下一个名字，其他错误原样返回，不得改写现有作品。
 * @param parent Existing authorized directory.
 * @param leaf Requested filename, including extension.
 * @param body Validated against the supported document types before any write.
 * @param authorize Check the current grant on retries and immediately before creation.
 * @returns Absolute path of the newly created work.
 */
export async function createDocument(parent: string, leaf: string, body: Record<string, unknown>, authorize?: AuthorizePublication): Promise<string> {
  projectName(leaf)
  for (let seq = 1; seq <= 100; seq++) {
    if (authorize) await authorize()
    const name = seq === 1 ? leaf : suffixedName(leaf, '-' + seq)
    const path = join(parent, name)
    const text = contents(name, body.kind, body.content)
    try {
      await replaceProjectText(path, null, text, { authorize })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw occupiedEntry()
}
