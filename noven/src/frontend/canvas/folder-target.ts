import { parentDir } from 'noven-ledger/workspace-model'
import type { ShellT } from '../locales.ts'

/**
 * [设计意图] 拖到同一个文件夹，树上、贴纸和抽屉给出同一个结果。
 * 只有含原件身份的目录可以接收。跨过目标不移动，松手用最后的位置重新核对；
 * 不能从一张卡片穿透到遮住的另一张，也不能把自己或上级目录移进去。
 */
export function folderLabels(t: ShellT) {
  return { move: t('spatial.air.move'), keep: t('spatial.air.keep') }
}
type Labels = ReturnType<typeof folderLabels>

export function canMoveTo(source: string, folder: string) {
  return !!source && source !== folder && parentDir(source) !== folder && !folder.startsWith(source + '/')
}
export function moveLabel(source: string, folder: string, labels: Labels) {
  return canMoveTo(source, folder) ? labels.move.replace('{where}', () => folder) : labels.keep
}

export function dropLabelStyle(win: Window, x: number, y: number) {
  const reversed = x > win.innerWidth - 248
  return {
    left: (reversed ? x - 16 : x + 16) + 'px',
    top: (y > win.innerHeight - 60 ? y - 48 : y + 16) + 'px',
    transform: reversed ? 'translateX(-100%)' : 'none',
  }
}

/** The board's native pointer capture cannot use a second drag overlay. */
export function folderTarget(doc: Document, source: string, labels: Labels, origin?: HTMLElement) {
  let current: HTMLElement | undefined
  let hint: HTMLElement | undefined
  function clear() {
    current?.classList.remove('folder-drop-hot')
    origin?.classList.remove('folder-drop-source')
    current = undefined
    hint?.remove()
    hint = undefined
  }
  function hit(x: number, y: number) {
    for (const node of doc.elementsFromPoint(x, y)) {
      if (node.closest('#trash-board,#folder-drawer-bg.open,.free-layer')) return
      const tile = node.closest<HTMLElement>('.sticker:not(.morph-out)')
      if (!tile || tile === origin) continue
      if (tile.dataset.folderPath && tile.dataset.folderId) return tile
      return
    }
  }
  function hover(x: number, y: number) {
    const target = hit(x, y)
    if (target !== current) clear()
    if (!target || !doc.defaultView) return false
    const folder = target.dataset.folderPath!
    if (!hint) {
      current = target
      origin?.classList.add('folder-drop-source')
      hint = doc.createElement('div')
      hint.className = 'nv-drop-label'
      hint.setAttribute('role', 'status')
      if (canMoveTo(source, folder)) {
        current.classList.add('folder-drop-hot')
        hint.dataset.zone = 'folder'
      }
      hint.textContent = moveLabel(source, folder, labels)
      doc.body.append(hint)
    }
    Object.assign(hint.style, dropLabelStyle(doc.defaultView, x, y))
    return true
  }
  return { hit, hover, clear }
}
