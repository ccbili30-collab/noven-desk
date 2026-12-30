import { DEFAULT_MINT_HEX } from '../palettes.ts'
import type { ShellT } from '../locales.ts'

type Action = () => void
type Crop = 'zoom' | 'x' | 'y'
export interface CardControls {
  label: 'card.add' | 'card.role' | 'card.event' | 'card.tag' | 'card.newTask' | 'card.bookmark'
  add?: Action
  task?: Action
  visit?: Action
  target?: HTMLElement
  color?: { value: string; set: (value: string) => void }
  remove?: Action
  move?: (direction: number) => void
  pin?: Action
  placing: boolean
  image?: Record<Crop, number> & { replace: Action; clear: Action; fit: Action; crop: (key: Crop, n: number) => void }
  undo?: Action
}
interface Hooks {
  track: (promise: Promise<void>) => void
  tools: (tools: CardControls) => void
  changed: (text: string) => void
  pick: (audio: boolean, handle: (file: File) => void) => void
  error: (failed: boolean) => void
  composing: (value: boolean) => void
  save: Action
}

async function importMedia(file: File, audio: boolean) {
  const encoded = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
  if (audio) {
    if (!file.type.startsWith('audio/') || file.size > 1024 * 1024) throw Error('audio size')
    return encoded(file)
  }
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const ratio = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/webp', .86)
}

export function connectCard(doc: Document, t: ShellT, hooks: Hooks) {
  const main = doc.querySelector<HTMLElement>('main:not([hidden])')!
  // Behaviours are part of the document. Renaming a file, moving it, or
  // changing the layout never changes which fields or lists can be edited.
  const one = (selector: string) => main.querySelector<HTMLElement>(selector)
  const graph = !!one('[data-list="graph"]')
  const map = !!one('[data-map],[data-layer]')
  const board = !!one('[data-list="tasks"]')
  let swatch: HTMLElement | null = null
  const editable = '[contenteditable]'
  let selected: HTMLElement | null = null
  let pic: HTMLElement | null = null
  let placing = false
  let previous = main.innerHTML
  const history: string[] = []
  let lastInput: { field: Element; time: number } | undefined
  const imports = new WeakMap<HTMLElement, symbol>()
  const graphNodes = () => [...main.querySelectorAll<HTMLElement>('[data-list="graph"] > [data-entry]')]
  const mapRoot = () => one('[data-map],[data-layer]') ?? main
  const selection = (el: HTMLElement | null) => {
    selected?.removeAttribute('data-selected')
    selected = el
    selected?.setAttribute('data-selected','')
  }
  const redo: string[] = []
  function changed(field?: Element) {
    if (board) {
      for (const column of main.querySelectorAll('[data-list="tasks"]')) {
        const count = column.querySelector('output')
        if (count) count.textContent = String([...column.querySelectorAll(':scope > [data-entry]')].filter(row => row.textContent?.trim()).length)
      }
    }
    const clean = main.cloneNode(true) as HTMLElement
    for (const attr of ['data-selected','data-map-mode']) {
      clean.querySelectorAll('['+attr+']').forEach(el => el.removeAttribute(attr))
    }
    const body = clean.innerHTML
    if (body === previous) return
    redo.length = 0
    const time = Date.now()
    if (!field || lastInput?.field !== field || time - lastInput.time > 600) history.push(previous)
    if (history.length > 12) history.shift()
    lastInput = field && { field, time }
    previous = body
    hooks.changed(body)
    toolbar()
  }
  function focus(el: HTMLElement) {
    const field = el.matches(editable) ? el : el.querySelector<HTMLElement>(editable)
    if (!field) return
    field.focus()
    doc.getSelection()?.selectAllChildren(field)
  }
  function redraw() {
    if (!graph) return
    const svg = one('[data-list="graph"] > svg')
    if (!svg) return
    svg.replaceChildren()
    for (const node of graphNodes()) {
      const path = doc.createElementNS('http://www.w3.org/2000/svg','path')
      path.setAttribute('d','M50 50L'+parseFloat(node.style.left)+' '+parseFloat(node.style.top))
      path.setAttribute('stroke','var(--t3)')
      path.setAttribute('stroke-dasharray','2 2')
      path.setAttribute('stroke-width','.5')
      svg.append(path)
    }
  }
  function addTag(parent: HTMLElement) {
    const node = doc.createElement('span')
    node.className = 'tag'
    node.contentEditable = 'plaintext-only'
    node.dataset.entry = ''
    node.dataset.placeholder = t('card.new')
    parent.insertBefore(node, parent.querySelector('[data-add]'))
    selection(node)
    changed()
    focus(node)
  }
  function normalize(parent: HTMLElement) {
    if (!parent.classList.contains('grid')) return
    const n = parent.children.length
    if (parent.dataset.axis === 'x') {
      parent.style.gridTemplateColumns = 'repeat('+n+',minmax(82rem,1fr))'
      parent.style.overflowX = 'auto'
    } else if (parent.style.gridTemplateRows.includes('repeat(')) {
      const cols = Number(parent.style.gridTemplateColumns.match(/repeat\((\d+)/)?.[1] ?? 1)
      parent.style.gridTemplateRows = 'repeat('+Math.ceil(n/cols)+',minmax(34rem,1fr))'
      parent.style.overflowY = 'auto'
    } else {
      parent.style.gridAutoRows = 'minmax(52rem,1fr)'
      parent.style.overflowY = 'auto'
    }
  }
  function duplicate(item: HTMLElement, parent: HTMLElement = item.parentElement!) {
    const copy = item.cloneNode(true) as HTMLElement
    copy.removeAttribute('data-selected')
    if (copy.hasAttribute('data-category')) {
      const active = one('[data-tab].active')?.dataset.tab
      copy.hidden = false
      if (active && active !== '0') copy.dataset.category = active
    }
    for (const field of [copy, ...copy.querySelectorAll<HTMLElement>(editable)]) {
      if (!field.matches(editable)) continue
      field.textContent = ''
      field.dataset.placeholder ||= t('card.new')
    }
    copy.querySelectorAll('input[type=checkbox]').forEach(box => box.removeAttribute('checked'))
    copy.querySelectorAll('img').forEach(img => img.remove())
    copy.querySelectorAll('audio').forEach(audio => { audio.removeAttribute('src'); audio.hidden = true })
    copy.querySelectorAll<HTMLElement>('.pic').forEach(img => img.replaceChildren())
    if (copy.matches('.check')) copy.querySelectorAll('input').forEach(input => input.checked = false)
    if (graph && item.hasAttribute('data-move')) {
      const center = one('[data-center]')!
      const occupied = [center, ...graphNodes()].map(n => [parseFloat(n.style.left) || 50, parseFloat(n.style.top) || 50] as const)
      // Find a gap around the people already placed. Never rearrange the user's graph.
      let gap = -1
      for (let y = 15; y <= 85; y += 5) for (let x = 14; x <= 86; x += 4) {
        const free = Math.min(...occupied.map(([cx, cy]) => Math.hypot((x - cx) * parent.clientWidth, (y - cy) * parent.clientHeight)))
        if (free <= gap) continue
        gap = free
        copy.style.left = x + '%'
        copy.style.top = y + '%'
      }
      center.before(copy)
      redraw()
    } else {
      if (parent === item.parentElement) item.after(copy)
      else parent.append(copy)
      normalize(parent)
    }
    selection(copy)
    changed()
    focus(copy)
  }
  async function put(file: File, target: HTMLElement, audio: boolean) {
    // Multiple replacements may finish in a different order from the user's choices.
    const request = Symbol()
    imports.set(target, request)
    hooks.error(false)
    try {
      const url = await importMedia(file, audio)
      if (!main.contains(target) || imports.get(target) !== request) return
      if (audio) {
        const player = target.parentElement!.querySelector('audio')!
        player.src = url
        player.hidden = false
        player.title = file.name
      } else {
        const img = doc.createElement('img')
        img.src = url
        img.alt = ''
        img.style.objectFit = 'contain'
        target.querySelectorAll(':scope > img,:scope > svg,:scope > .poses').forEach(el => el.remove())
        target.childNodes.forEach(n => { if (n.nodeType === 3) n.remove() })
        target.prepend(img)
        pic = target
      }
      changed()
      toolbar()
    } catch {
      if (main.contains(target) && imports.get(target) === request) hooks.error(true)
    }
  }
  function choose(target: HTMLElement, audio = false) {
    hooks.pick(audio,file => { hooks.track(put(file,target,audio)) })
  }
  function restore(from: string[], to: string[]) {
    const version = from.pop()
    if (version === undefined) return
    to.push(previous)
    selection(null)
    pic = swatch = null
    placing = false
    lastInput = undefined
    main.innerHTML = version
    previous = version
    hooks.changed(version)
    toolbar()
  }
  function toolbar() {
    const tools: CardControls = { label:'card.add', placing }
    if (history.length) tools.undo = () => restore(history, redo)
    const item = selected
    if (swatch) {
      const box = swatch
      const code = box.querySelector('[data-hex]')
      tools.color = {
        value: /^#[a-f0-9]{6}$/i.test(code?.textContent ?? '') ? code!.textContent! : DEFAULT_MINT_HEX,
        set(value) {
          box.style.background = value
          if (code) code.textContent = value
          changed(box)
        },
      }
    }
    if (item?.parentElement?.dataset.list === 'tasks') {
      const other = [...main.querySelectorAll<HTMLElement>('[data-list="tasks"]')].find(el => el !== item.parentElement)
      if (other) tools.task = () => { other.append(item); changed() }
    }
    if (item?.parentElement?.dataset.list === 'links') {
      const url = item.textContent?.match(/https?:\/\/[^\s]+/i)?.[0]
      const link = item.querySelector('span')?.textContent?.trim().match(/https?:\/\/[^\s]+/i)?.[0] ?? url
      if (link) tools.visit = () => window.open(link,'_blank','noopener,noreferrer')
    }
    if (map) tools.pin = () => {
      placing = !placing
      selection(null)
      pic = null
      mapRoot().toggleAttribute('data-map-mode',placing)
      toolbar()
    }
    const parent = item?.parentElement
    const list = parent?.hasAttribute('data-list') ? parent : one('[data-list]')
    if (list && !list.querySelector(':scope > [data-add]')) {
      const type = list.dataset.list
      const entries = [...list.querySelectorAll<HTMLElement>(':scope > [data-entry]')]
      const entry = item ?? entries.filter(n => !n.hidden).at(-1) ?? entries.at(-1) ??
        (type === 'tasks' ? one('[data-list=tasks] > [data-entry]') : null)
      if (type === 'tasks') tools.label = 'card.newTask'
      if (type === 'links') tools.label = 'card.bookmark'
      if (type === 'graph') tools.label = 'card.role'
      if (type === 'timeline') tools.label = 'card.event'
      if (type === 'tags') {
        tools.label = 'card.tag'
        tools.add = () => addTag(list)
      } else if (entry && type !== 'pins') {
        tools.add = () => {
          if (type === 'tasks' && !item && !entry.textContent?.trim() && entry.parentElement === list) return focus(entry)
          duplicate(entry, list)
        }
      }
    }
    if (item && parent) {
      const siblings = [...parent.querySelectorAll(':scope > [data-entry]')]
      if (!item.hasAttribute('data-move') && siblings.length > 1) tools.move = direction => {
        const sibling = siblings[siblings.indexOf(item) + direction]
        if (!sibling) return
        if (direction < 0) sibling.before(item)
        else sibling.after(item)
        changed()
      }
      if (item.hasAttribute('data-pin') || parent.dataset.list === 'tags' || siblings.length > 1) tools.remove = () => {
        selection(null)
        pic = null
        item.remove()
        redraw()
        normalize(parent)
        changed()
      }
    }
    const imageBox = pic
    const img = imageBox?.querySelector<HTMLImageElement>('img:not([data-placeholder])')
    if (img && imageBox) tools.image = {
      replace: () => choose(imageBox),
      clear: () => { imports.delete(imageBox); img.remove(); changed() },
      fit: () => {
        img.style.objectFit='contain'
        img.style.removeProperty('transform')
        img.style.objectPosition = '50% 50%'
        delete img.dataset.zoom
        delete img.dataset.x
        delete img.dataset.y
        changed()
      },
      zoom: Number(img.dataset.zoom ?? 100), x: Number(img.dataset.x ?? 50), y: Number(img.dataset.y ?? 50),
      crop: (key,n) => {
        img.dataset[key] = String(n)
        img.style.objectFit = 'cover'
        img.style.transform = 'scale(' + Number(img.dataset.zoom ?? 100)/100 + ')'
        img.style.transformOrigin = img.style.objectPosition = (img.dataset.x ?? 50)+'% '+(img.dataset.y ?? 50)+'%'
        changed(img)
      },
    }
    if (tools.image && imageBox) {
      tools.target = imageBox
      delete tools.remove
      delete tools.move
      delete tools.task
    } else if (tools.color && swatch) tools.target = swatch
    else if (item && (tools.move || tools.remove || tools.visit || tools.task)) tools.target = item
    hooks.tools(tools)
  }
  function position(node: HTMLElement, e: MouseEvent, dx = 0, dy = 0) {
    const rect = node.parentElement!.getBoundingClientRect()
    const percent = (offset: number, size: number, span: number) => {
      const pad = Math.min(.5,(span / 2 + 4) / size)
      return (Math.min(1-pad,Math.max(pad,offset / size))*100).toFixed(2)+'%'
    }
    node.style.left = percent(e.clientX-dx-rect.left,rect.width,node.offsetWidth)
    node.style.top = percent(e.clientY-dy-rect.top,rect.height,node.offsetHeight)
    redraw()
  }
  let point: SVGCircleElement | null = null
  let dragging: { node: HTMLElement; startX: number; startY: number; dx: number; dy: number; initial: string; moved: boolean } | null = null
  doc.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return
    const el = e.target as HTMLElement
    point = el.closest<SVGCircleElement>('[data-curve] circle')
    if (point) {
      point.setPointerCapture(e.pointerId)
      e.preventDefault()
      return
    }
    const node = el.closest<HTMLElement>('[data-move]')
    if (!node || el.closest(editable) || placing) return
    const r = node.getBoundingClientRect()
    dragging = { node, startX:e.clientX, startY:e.clientY, dx:e.clientX-r.left-r.width/2,
      dy:e.clientY-r.top-r.height/2, initial:node.style.cssText, moved:false }
    e.preventDefault()
  })
  doc.addEventListener('pointermove', e => {
    if (!e.isPrimary) return
    if (dragging) {
      if (!dragging.moved) {
        if (Math.hypot(e.clientX-dragging.startX,e.clientY-dragging.startY) < 4) return
        if (!e.buttons) { dragging = null; return }
        doc.documentElement.setPointerCapture(e.pointerId)
        dragging.moved = true
        pic = swatch = null
        selection(dragging.node)
      }
      position(dragging.node,e,dragging.dx,dragging.dy)
    }
    const matrix = point?.getScreenCTM()
    if (!point || !matrix) return
    const pos = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
    point.setAttribute('cy',String(Math.round(Math.min(157, Math.max(8,pos.y)))))
    let line = point.previousElementSibling
    while (line && line.tagName !== 'polyline') line = line.previousElementSibling
    if (!line) return
    const points = []
    for (let n = line.nextElementSibling; n?.tagName === 'circle'; n = n.nextElementSibling) {
      points.push(n.getAttribute('cx')+','+n.getAttribute('cy'))
    }
    line.setAttribute('points',points.join(' '))
    if (line.previousElementSibling?.tagName === 'polygon') line.previousElementSibling.setAttribute('points','24,157 '+points.join(' ')+' 260,157')
  })
  const release = (e: PointerEvent) => {
    if (!e.isPrimary) return
    if (e.type === 'pointercancel' && dragging?.moved) {
      dragging.node.style.cssText = dragging.initial
      redraw()
      toolbar()
    } else if (dragging?.moved || point) changed()
    dragging = null
    point = null
  }
  doc.addEventListener('pointerup',release)
  doc.addEventListener('pointercancel',release)
  doc.addEventListener('click', e => {
    const el = e.target as HTMLElement
    if (el === doc.documentElement) return
    if (placing && mapRoot().contains(el)) {
      const node = doc.createElement('div')
      node.dataset.pin = ''
      node.dataset.entry = ''
      node.dataset.move = ''
      const text = doc.createElement('span')
      text.contentEditable = 'plaintext-only'
      text.dataset.placeholder = t('card.new')
      node.append(text)
      mapRoot().append(node)
      position(node,e)
      placing = false
      mapRoot().removeAttribute('data-map-mode')
      selection(node)
      changed()
      focus(node)
      return
    }
    swatch = el.closest<HTMLElement>('[data-swatch]')
    selection(el.closest<HTMLElement>('[data-entry]'))
    pic = el.closest('[data-pin]') ? null : el.closest<HTMLElement>('.pic')
    toolbar()
    if (el.closest(editable) || el.closest('[data-move]') === el) return
    const sound = el.closest<HTMLElement>('[data-sound]')
    if (sound) return choose(sound,true)
    if (pic) {
      if (!pic.querySelector('img:not([data-placeholder])') || e.detail > 1) choose(pic)
      return
    }
    const add = el.closest<HTMLElement>('[data-add]')
    if (add) {
      const list = add.parentElement!
      if (list.dataset.list === 'tags') return addTag(list)
      const item = [...list.querySelectorAll<HTMLElement>(':scope > [data-entry]')].at(-1)
      if (item) duplicate(item)
    }
    const tab = el.closest<HTMLElement>('[data-tab]')
    if (tab) {
      for (const b of tab.parentElement!.children) b.classList.toggle('active',b===tab)
      const layer = one('[data-layer]')
      if (layer) layer.dataset.layer = tab.dataset.tab!
      selection(null)
      pic = null
      main.querySelectorAll<HTMLElement>('[data-category]').forEach(n => n.hidden = tab.dataset.tab !== '0' && tab.dataset.tab !== n.dataset.category)
      changed()
    }
    const toggle = el.closest<HTMLElement>('[data-toggle]')
    if (toggle) {
      toggle.classList.toggle('active')
      one('[data-canvas]')?.classList.toggle(toggle.dataset.toggle!)
      changed()
    }
  })
  doc.addEventListener('dragover',e => e.preventDefault())
  doc.addEventListener('drop',e => {
    e.preventDefault()
    const el = e.target as HTMLElement
    const file = e.dataTransfer?.files[0]
    if (!file) return
    const target = el.closest<HTMLElement>('.pic') ?? el.closest('.line')?.querySelector<HTMLElement>('[data-sound]')
    if (target) hooks.track(put(file,target,target.hasAttribute('data-sound')))
  })
  doc.addEventListener('input',e => {
    const input = e.target as HTMLInputElement
    if (input.matches(editable) && !input.textContent && !e.isComposing) input.replaceChildren()
    if (input.tagName === 'INPUT') {
      if (input.type === 'checkbox') input.toggleAttribute('checked',input.checked)
      else input.setAttribute('value',input.value)
      if (input.type === 'color') {
        const id = input.dataset.swatchId
        if (id && /^\d+$/.test(id)) one('[data-light]')?.style.setProperty('--sample-' + id, input.value)
        for (const out of main.querySelectorAll<HTMLElement>('[data-color]')) {
          if (out.dataset.color === id) out.style.background = input.value
        }
        for (const out of main.querySelectorAll<HTMLElement>('[data-hex]')) {
          if (out.dataset.hex === id) out.textContent = input.value
        }
      }
      if (input.hasAttribute('data-rating')) {
        const out = input.closest('.grid')?.querySelector('output')
        const level = Math.max(0, Math.min(5, Math.floor(Number(input.value) || 0)))
        if (out) out.textContent = '★'.repeat(level) + '☆'.repeat(5-level)
      }
      if (input.hasAttribute('data-percent')) {
        const output = input.previousElementSibling?.querySelector('output')
        if (output) output.textContent = input.value+'%'
      }
      if (input.hasAttribute('data-compare') && input.parentElement?.hasAttribute('data-split')) {
        input.parentElement.style.setProperty('--split', input.value+'%')
      } else if (input.hasAttribute('data-compare')) {
        const [a,b,knob] = [...input.parentElement!.children] as HTMLElement[]
        if (a && b && knob) {
          a.style.width = knob.style.left = input.value+'%'
          b.style.width = (100-Number(input.value))+'%'
        }
      }
    }
    changed(input)
  })
  doc.addEventListener('paste', e => {
    const file = e.clipboardData?.files[0]
    if (file && file.type.startsWith('image/') && pic) {
      e.preventDefault()
      hooks.track(put(file,pic,false))
    }
  })
  doc.addEventListener('compositionstart',() => hooks.composing(true))
  doc.addEventListener('compositionend', e => { hooks.composing(false); changed(e.target as Element) })
  doc.addEventListener('keydown',e => {
    if (e.isComposing) return
    const target = e.target as HTMLElement
    if (target.matches('[data-media],[data-add]') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      target.click()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) restore(redo, history)
      else restore(history, redo)
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); hooks.save() }
    if (e.key === 'Escape' && !e.isComposing) {
      if (placing) { placing = false; mapRoot().removeAttribute('data-map-mode'); toolbar() }
      else if (selected || pic || swatch) { selection(null); pic = swatch = null; toolbar() }
      else window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
    }
  })
  toolbar()
}
