import type { DeskTile } from 'noven-ledger/workspace-board'
import type { StudioTrial } from '../../protocol/studio-work.d.ts'
import { faceContact, type DeskCover } from './desk-scroll.ts'
import { duration } from '../../controls/motion/timing.ts'
import { faceReveal, workFinish } from '../../controls/motion/work-finish.ts'
import { workFrames } from '../../controls/motion/work-motion.ts'
import { nativeButton } from '../ui/native-action.ts'
import { issueText, studioCopy as copy } from '../assistant/words.ts'
import { physicalDesk } from './physical-desk.ts'

// Only a fresh image chosen by the author may supersede their own uncommitted photo.
type OpenTrial = { replace:()=>boolean; reveal:()=>void }
const offers = new WeakMap<Document,Map<string,OpenTrial>>()

export type Choice = 'use' | 'decline'
type Trial = {
  doc: Document
  tile: DeskTile
  current: () => boolean
  decide: (choice: Choice) => void
  cover?: string
  obstruction?: DeskCover
  onReady?: () => void
}

/** The proposal is an inert sheet over the original. No layout mutation, focus
 * change or permanent DOM replacement. Escape and looking away only fold it. */
export function showFaceTrial({ doc, tile, current, decide, cover, obstruction, onReady }: Trial) {
  const group = offers.get(doc) ?? new Map<string,OpenTrial>()
  const previous = group.get(tile.id)
  if (previous && (!cover || !previous.replace())) {
    // Only a request from the author may bring a folded proposal back into view.
    if (cover) previous.reveal()
    return
  }
  const grip = physicalDesk.get(doc)!
  const owner = new AbortController()
  const { signal } = owner
  const bar = doc.createElement('div')
  const title = tile.displayTitle || tile.title
  bar.className = 'nv-face-choice'
  bar.setAttribute('role','group')
  bar.setAttribute('aria-label', [copy.trial, title, tile.illustration?.caption].filter(Boolean).join(' · '))
  const original = nativeButton(doc,'trialCompare')
  const use = nativeButton(doc,'trialUse')
  const no = nativeButton(doc,'trialNo',undefined,true)
  const reopen = nativeButton(doc,'trialShow')
  const hint = doc.createElement('span')
  hint.setAttribute('role','status')
  const paper = grip.facePreview(tile, title, cover)
  paper.dataset.trial = ''
  let folded = false
  let comparing = false
  let phase: StudioTrial['phase'] = 'preview'
  const pictures = [...paper.querySelectorAll('img')]
  let photo: 'checking'|'invalid'|'ready'=cover || pictures.length ? 'checking':'ready'
  let shown = false
  let reveal: Animation | undefined
  let finish: (() => void) | undefined
  function clearReveal() {
    reveal?.cancel()
    finish?.()
  }
  signal.addEventListener('abort',clearReveal,{once:true})
  let anchor: HTMLElement | undefined
  const watch = new ResizeObserver(()=>paint())
  function paint() {
    if (signal.aborted) return
    const card = current() ? grip.element(tile.id) : undefined
    if (card !== anchor) {
      clearReveal()
      watch.disconnect()
      paper.remove()
      anchor=card
      if (card) watch.observe(card)
    }
    // Once an accepted cover fails to save, the layout notice owns recovery.
    if (phase==='failed' || !card || !card.isConnected || card.dataset.parked === '1' || card.classList.contains('is-live')) {
      clearReveal()
      bar.hidden=true
      paper.remove()
      return
    }
    const box = card.getBoundingClientRect()
    const w = doc.documentElement.clientWidth, h = doc.documentElement.clientHeight
    bar.hidden = !box.width || !box.height || box.bottom < 8 || box.right < 8 || box.left >= w || box.top >= h
    if (bar.hidden) { clearReveal(); paper.remove(); return }
    if (!paper.isConnected) card.append(paper)
    const pending = phase === 'preview' && photo!=='invalid'
    use.disabled = photo!=='ready'
    const stale = phase === 'stale'
    original.hidden = use.hidden = folded || !pending || photo!=='ready'
    no.hidden = folded || phase === 'saving'
    const label = pending ? copy.trialDecline : copy.dismissTrial
    if (no.getAttribute('aria-label') !== label) {
      no.setAttribute('aria-label', label)
      no.querySelector('.nv-caption')!.textContent = label
    }
    reopen.hidden = !folded
    original.setAttribute('aria-pressed', String(comparing))
    hint.hidden = folded || pending
    hint.textContent = photo==='invalid' ? issueText.coverInvalid : pending ? '' : stale ? copy.stale : copy.adopting
    bar.dataset.folded = String(folded)
    paper.hidden = folded || comparing || stale || photo!=='ready'
    if (paper.hidden || !pending) clearReveal()
    if (!shown && !paper.hidden && pending) {
      shown = true
      const at=faceContact(card,obstruction ?? (()=>null))
      if (at) reveal = workFrames(paper,faceReveal(at.x,at.y),
        {delay:duration.switch,duration:duration.pan,fill:'backwards'})
      if (reveal) finish=workFinish(paper,'trial',duration.switch + duration.place)
    }
    const left = Math.max(6, Math.min(w - bar.offsetWidth - 6, box.right - bar.offsetWidth - 6))
    const above = box.top - bar.offsetHeight - 5
    const y = above > 10 && !folded ? above : box.top + 6
    bar.style.left = left + 'px'
    bar.style.top = Math.max(6,Math.min(h - bar.offsetHeight - 6, y)) + 'px'
  }
  const choose = (choice: Choice) => {
    if (!current() || signal.aborted || (choice==='use' && photo!=='ready')) return
    decide(choice)
  }
  no.onclick = () => choose('decline')
  use.onclick = () => choose('use')
  original.onclick = () => { comparing = !comparing; paint() }
  reopen.onclick = () => { folded=comparing=false; paint(); original.focus({preventScroll:true}) }
  bar.append(hint,original,no,use,reopen)
  bar.addEventListener('pointerdown',e=>e.stopPropagation())
  bar.addEventListener('click',e=>e.stopPropagation())
  doc.body.append(bar)
  doc.addEventListener('pointerdown',event=>{
    if (!bar.contains(event.target as Node) && !folded && phase !== 'saving') {
      folded=true; paint()
    }
  },{signal,capture:true})
  doc.addEventListener('keydown',event=>{
    if (event.key !== 'Escape' || folded || bar.hidden || event.isComposing || event.defaultPrevented ||
        doc.activeElement?.closest('input,textarea,[contenteditable=true]') ||
        doc.querySelector('#zoom-bg.open,#folder-drawer-bg.open,#sky-pop.open,#trash-board.open')) return
    event.preventDefault()
    event.stopPropagation()
    folded=true
    const focus = bar.contains(doc.activeElement)
    paint()
    if (focus) reopen.focus({ preventScroll:true })
  },{signal,capture:true})
  doc.addEventListener('noven-board-changed',paint,{signal})
  doc.addEventListener('scroll',paint,{capture:true,passive:true,signal})
  doc.defaultView?.addEventListener('resize',paint,{signal})
  paint()
  if (photo==='checking') {
    // Keep the original visible until the entire new face (including gallery photos) can paint.
    for (const image of pictures) image.loading='eager'
    const loaded=(ok:boolean)=>{
      if(signal.aborted)return
      photo=ok?'ready':'invalid'
      paint()
      if (ok) onReady?.()
    }
    void Promise.all(pictures.map(image=>image.decode())).then(
      ()=>loaded(pictures.length>0 && pictures.every(image=>image.naturalWidth>0)),()=>loaded(false))
  }
  const surface = {
    ready: () => photo==='ready',
    reveal() {
      if (signal.aborted) return
      folded=comparing=false
      paint()
      anchor?.scrollIntoView({block:'nearest',inline:'nearest'})
      paint()
    },
    stage(value: StudioTrial['phase']) { phase=value; paint() },
    dispose() {
      const focus = bar.contains(doc.activeElement)
      if (signal.aborted) return
      group.delete(tile.id)
      owner.abort()
      watch.disconnect()
      paper.remove()
      bar.remove()
      if (focus && anchor?.isConnected) anchor.focus({preventScroll:true})
    },
  }
  group.set(tile.id,{
    replace() {
      if (!cover || phase !== 'preview') return false
      decide('decline')
      return !group.has(tile.id)
    },
    reveal:surface.reveal
  })
  offers.set(doc,group)
  return surface
}
