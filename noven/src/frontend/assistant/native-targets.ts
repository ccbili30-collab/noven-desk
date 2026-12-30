import { nativeButton } from '../ui/native-action.ts'
import { stickerFragment } from './change-fragment.ts'
import type { Target } from './work-targets.ts'

function snippet(doc: Document, target: Target) {
  if (!target.proposal) return
  const parts = stickerFragment(target.proposal)
  if (!parts.length) return
  const card = doc.createElement('div')
  card.className = 'nv-work-fragment'
  card.setAttribute('aria-hidden', 'true')
  card.dataset.stage = target.active ? 'proposed' : 'written'
  for (const line of parts) {
    const text = doc.createElement(line.kind === 'del' ? 'del' : 'ins')
    text.textContent = line.text
    if (card.firstChild && parts[0]?.kind === 'del' && line.kind === 'add') card.append('→')
    card.append(text)
  }
  return card
}

/**
 * [设计意图] 只装饰原来的贴纸，题名、连线、布局、选中对象都属于作者。
 * 直接在同源画布中接入统一按钮。刷新时跟随画布通知，没有轮询或第二套坐标。
 */
export function markTargets(
  targets: ReadonlyMap<string, Target>,
  label: (target: Target) => string,
  open: (target: Target, button: HTMLButtonElement) => void,
  pointers = false
) {
  const frame = document.querySelector<HTMLIFrameElement>('iframe.nv-sp-frame')
  if (!frame || !targets.size) return
  let release = () => {}
  const mount = () => {
    release()
    const doc = frame.contentDocument
    if (!doc || doc.location.origin !== location.origin) return
    const live = new Map<
      HTMLElement,
      { target: Target; remove: () => void; button?: HTMLButtonElement }
    >()
    const lookup = (card: HTMLElement) => {
      const data = card.dataset
      const path = data.sourcePath || data.folderPath || data.path
      const target = path ? targets.get(path) : undefined
      return target && target.fileId === (data.sourceId || data.folderId) ? target : undefined
    }
    const paint = () => {
      for (const [card, mark] of live) {
        if (
          !card.isConnected ||
          (mark.button && !mark.button.isConnected) ||
          card.dataset.parked === '1' ||
          lookup(card) !== mark.target
        ) {
          mark.remove()
          live.delete(card)
        }
      }
      for (const card of doc.querySelectorAll<HTMLElement>(
        'article.sticker:not([data-parked="1"])'
      )) {
        if (live.has(card)) continue
        const target = lookup(card)
        const head = card.querySelector<HTMLElement>(':scope > .st-head')
        if (!target || !head) continue
        if (pointers && !target.active && target.light !== 'seen') continue
        if (pointers || target.light === 'seen') {
          card.dataset.work = target.light
          if (target.media) card.dataset.workMedia = target.media
          live.set(card, {
            target,
            remove: () => {
              delete card.dataset.work
              delete card.dataset.workMedia
            }
          })
          continue
        }
        const caption = label(target)
        const failed=target.light==='failed'
        const button = nativeButton(doc, failed?'cause':target.active ? 'chat' : 'sideBySide', caption, !failed)
        button.dataset.hit = '24'
        button.classList.add('nv-work-mark')
        button.setAttribute('aria-label', caption + ' ' + target.path)
        button.title = caption+' · '+target.path
        button.addEventListener('pointerdown', (event) => event.stopPropagation())
        button.addEventListener('click', (event) => {
          event.stopPropagation()
          if (lookup(card) === target) open(target,button)
        })
        head.insertBefore(button, head.querySelector('.st-live-btn,.st-more'))
        card.dataset.work = target.light
        if (target.media) card.dataset.workMedia = target.media
        const note = snippet(doc, target)
        if (note) card.append(note)
        live.set(card, {
          target,
          button,
          remove: () => {
            delete card.dataset.work
            delete card.dataset.workMedia
            button.remove()
            note?.remove()
          }
        })
      }
    }
    doc.addEventListener('noven-board-changed', paint)
    paint()
    release = () => {
      doc.removeEventListener('noven-board-changed', paint)
      for (const mark of live.values()) mark.remove()
      live.clear()
    }
  }
  frame.addEventListener('load', mount)
  mount()
  return () => {
    release()
    frame.removeEventListener('load', mount)
  }
}
