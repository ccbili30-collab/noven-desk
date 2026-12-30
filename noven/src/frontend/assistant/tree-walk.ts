import { createSnapshotStore } from 'noven-store'
import { delay, treeEntry, refreshEntry } from './tree-entry.ts'
import { classifyWorkspaceFile, isTextEditableKind } from 'noven-ledger/workspace-board'
import type { Desk } from '../desk.ts'
import type { StudioRoute } from '../../protocol/studio-route.ts'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import { drawHands, hand } from '../../controls/motion/mint-hand.ts'
import { duration, motionPreference } from '../../controls/motion/timing.ts'
import {
  contactPose,
  forgetContact,
  pointOfContact,
  occupyContact,
  retainContact,
  seedContact,
  workPointer,
  type Contact
} from '../../controls/motion/work-motion.ts'
import { editFrames, type EditFrame } from './edit-frames.ts'
import { sourcePassage, matchesVisit, type PageText } from './source-passage.ts'

export type Branch = { token:string; navigating?:boolean; root: string; dirs: Record<string, boolean>; path: string; fileId?: string }
export type Paper = PageText & {
  /** The handoff checks the completed passage even while older letters are still visible. */
  settled: PageText
  root: string
  still: boolean
  path: string
  fileId: string
  phase: 'open' | 'read' | 'select' | 'changed' | EditFrame['phase']
  token: string
  title: string
  reading: boolean
  reconstructed?: boolean
}

function treeRow(path: string) {
  return document.querySelector<HTMLElement>(
    '.nv-stree-scroll .nv-stree-row[data-entry-path="' + CSS.escape(path) + '"]'
  )
}

/**
 * [设计意图] 从上一个文件沿作者平时使用的目录树走到下一处。临时展开和选中只属跟随，
 * 避免挤掉作者原有的打开状态。接手即停，退出归还视野。只有树上对象和原件身份
 * 都能核实时才展示正文，否则只看当时的记录。
 */
export function treeWalk(send: (data: object) => void) {
  const branch = createSnapshotStore<Branch | null>(null)
  const paper = createSnapshotStore<Paper | null>(null)
  let current: AbortController | undefined
  let surface: HTMLElement | undefined
  let clear: (() => void) | undefined
  let scannedCard: HTMLElement | undefined
  const priorScroll = new Map<HTMLElement, number>()
  let token = ''
  let align:(()=>void)|undefined
  let borrowed=false
  const refresh=()=>{
    if(!token||borrowed||current?.signal.aborted)return
    const visit=branch.getSnapshot()
    if(visit?.navigating){
      const row=treeRow(aim)
      const target=row?.querySelector<HTMLElement>(folderAim?'.nv-stree-fold':'.nv-stree-lbl')??row
      const bounds=target?.getBoundingClientRect()
      if(bounds?.width && bounds.height)point({x:bounds.left+Math.min(24,bounds.width/2),y:bounds.top+bounds.height/2},undefined,true)
    } else if(paper.getSnapshot()?.token===token)align?.()
  }
  let aim='',folderAim=false
  function clearScanCard() {
    if (!scannedCard) return
    delete scannedCard.dataset.work
    delete scannedCard.dataset.workMedia
    scannedCard = undefined
  }
  function lift() {
    clear?.()
    clear = undefined
    clearScanCard()
    surface?.remove()
    surface = undefined
  }
  function leave() {
    if (token) {
      retainContact()
      contactPose()
    }
    current?.abort()
    current = undefined
    lift()
    if (token) forgetContact()
    token = ''
    branch.set(null)
    paper.set(null)
    for (const [node, top] of priorScroll) if (node.isConnected) node.scrollTop = top
    priorScroll.clear()
  }
  /**
   * [设计意图] 原件消失或被同名替换只让这次定位失效。接手必须来自作者。
   * 下一步可能正在核对另一份原件，旧树节点失效不能中断它。
   */
  function invalidate(visit: Branch) {
    if (branch.getSnapshot() !== visit) return
    if (visit.token !== token) {
      branch.set(null)
      if (paper.getSnapshot()?.token !== token) paper.set(null)
      return
    }
    send({ kind: 'located', token, shown: false, at: pointOfContact() })
    leave()
  }
  function park() {
    current?.abort()
    lift()
  }
  function pause() {
    if (!token) return
    retainContact()
    park()
    send({ kind: 'stay', token })
  }
  function point(at: Contact, sweep?: Contact, still = false) {
    clear?.()
    if (!surface) {
      surface = document.createElement('div')
      surface.className = 'nv-work-presence nv-walk-hand'
      surface.setAttribute('aria-hidden', 'true')
      document.body.append(surface)
    }
    surface.toggleAttribute('data-at-line',paper.getSnapshot()?.token===token)
    delete surface.dataset.resting
    if (still || motionPreference().matches) {
      seedContact(at)
      const cursor = document.createElement('span')
      cursor.className = 'nv-assistant-cursor'
      cursor.style.left = at.x - 3 + 'px'
      cursor.style.top = at.y - 3 + 'px'
      surface.append(cursor)
      drawHands(cursor, [hand(at)])()
      clear = occupyContact(cursor)
      return 0
    }
    const last = pointOfContact()
    const distance = last ? Math.hypot(last.x - at.x, last.y - at.y) : 0
    const approach = sweep
      ? duration.switch
      : Math.min(duration.reveal, duration.switch + distance * 0.35)
    clear = workPointer(surface, [{ at, ...(sweep ? { sweep } : {}) }], approach)
    return approach
  }
  async function locate(desk: Desk, activity: () => StudioActivity | null, request: StudioRoute) {
    current?.abort()
    current = new AbortController()
    const { signal } = current
    const { path, root } = request
    token = request.token
    borrowed=false
    contactPose()
    if (request.origin) seedContact(request.origin)
    const viewport=document.querySelector('.nv-workspace')?.getBoundingClientRect()
    retainContact(pointOfContact() ?? (viewport && {x:viewport.left+viewport.width/2,y:viewport.bottom-62}))
    const matches = (fileId: string) => {
      const target = treeEntry(desk, root, path)
      return target?.fileId === fileId && matchesVisit(request, activity(), fileId, target.changedAt)
    }
    const endRoute=()=>{
      const visit=branch.getSnapshot()
      if(visit?.navigating && !signal.aborted)branch.set({...visit,navigating:false})
    }
    const finish = (shown: boolean) => {
      if (!signal.aborted) {
        endRoute()
        send({ kind: 'located', token: request.token, shown, at: pointOfContact() })
        if (!shown) {
          const phase = paper.getSnapshot()?.phase
          const keep = (phase === 'read' || phase === 'changed') &&
            (!path || (request.brief && paper.getSnapshot()?.path === path))
          if (!keep) paper.set(null)
          const visit = branch.getSnapshot()
          if (path && (visit?.path !== path || !visit.fileId || !matches(visit.fileId))) branch.set(null)
          if (request.brief && surface && (keep || path === branch.getSnapshot()?.path))
            surface.dataset.resting = 'true'
          else lift()
        }
      }
    }
    if (!path) {
      finish(false)
      return
    }
    const rowFor = (name: string) => treeEntry(desk, root, name)
    let row = rowFor(path)
    const witnessed = request.read?.match?.original
    if ((!row && request.edit) || (witnessed && row?.fileId !== witnessed.fileId)) {
      row = await refreshEntry(desk, root, path, signal)
      if (signal.aborted) return
    }
    if (!row || !row.fileId || (request.folder !== 'either' && !!row.dir !== !!request.folder)) return finish(false)
    const fileId = row.fileId
    const valid = () => !signal.aborted && !document.hidden && matches(fileId)
    if (!valid()) return finish(false)
    const still = !!request.still || motionPreference().matches
    const active = paper.getSnapshot()
    const state = branch.getSnapshot()
    const manuscript = classifyWorkspaceFile(path) === 'markdown' || /(?:^|\/)readme$/i.test(path)
    const ready = manuscript && !row.dir && (request.edit || request.read) ? import('./EditingDocument.tsx').then(() => true, () => false) : undefined
    const opening = active?.path !== path || active.fileId !== fileId || state?.path !== path
    let dirs = state?.root === root ? state.dirs : {}
    const set = (chosen: string) => {
      const identity = chosen && rowFor(chosen)?.fileId
      branch.set({ token, root, dirs, navigating:true, path: chosen, ...(identity && { fileId: identity }) })
    }
    const wait = (ms: number) => delay(still ? 0 : ms, signal)
    try {
      if (!opening && state) branch.set({ ...state, token })
      if (opening) {
        set(state?.path ?? '')
        const parts = path.split('/')
        const start = state?.path?.split('/') ?? []
        for (let n = 1; n <= parts.length; n++) {
          if (!valid()) return finish(false)
          const name = parts.slice(0, n).join('/')
          const folder = n < parts.length || !!row.dir
          if (folder && dirs[name] && name === start.slice(0, n).join('/') && n < parts.length)
            continue
          let target = treeRow(name)
          for (let retry = 0; (!target || !target.getBoundingClientRect().width) && retry < 12 && valid(); retry++) {
            await delay(duration.stagger, signal)
            target = treeRow(name)
          }
          const entry = rowFor(name)
          if (!valid() || !target || !entry?.fileId || entry.fileId !== target.dataset.entryId)
            return finish(false)
          const tree = target.closest<HTMLElement>('.nv-stree-scroll')
          if (!tree) return finish(false)
          /* 手作滚动项目分区。对话在前时只滚动画布上的目录树。 */
          const rail = getComputedStyle(tree).overflowY === 'visible'
            ? tree.closest<HTMLElement>('.nv-work-threads') : tree
          if (!rail) return finish(false)
          if (!priorScroll.has(rail)) priorScroll.set(rail,rail.scrollTop)
          const frame = rail.getBoundingClientRect(),
            bounds = target.getBoundingClientRect()
          if (bounds.top < frame.top || bounds.bottom > frame.bottom) {
            rail.scrollTop += bounds.top - frame.top - frame.height * 0.36
            await wait(duration.micro)
          }
          if (!valid() || !target.isConnected) return finish(false)
          const control =
            target.querySelector<HTMLElement>(folder ? '.nv-stree-fold' : '.nv-stree-lbl') ?? target
          const box = control.getBoundingClientRect()
          const x = box.left + Math.min(24, box.width / 2),
            y = box.top + box.height / 2
          if (!target.contains(document.elementFromPoint(x, y))) return finish(false)
          aim=name
          folderAim=folder
          const travel = point({ x, y }, undefined, still)
          await wait(travel)
          if (!valid() || entry.fileId !== treeRow(name)?.dataset.entryId) return finish(false)
          if (paper.getSnapshot()?.path !== name) paper.set(null)
          if (folder) dirs = { ...dirs, [name]: true }
          set(name)
          await wait(folder ? duration.panel : duration.dissolve)
        }
      }
      if (!valid()) return finish(false)
      endRoute()
      if (row.dir) {
        paper.set(null)
        return finish(false)
      }
      if (/\.(?:png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(path)) {
        const frame = document.querySelector<HTMLIFrameElement>('iframe.nv-sp-frame')
        const doc = frame?.contentDocument
        const card = doc?.querySelector<HTMLElement>(
          `article.sticker[data-source-path="${CSS.escape(path)}"]:not(.morph-out)`
        )
        if (card && frame && (!card.dataset.sourceId || card.dataset.sourceId === fileId)) {
          if (!doc?.querySelector('.sticker.dragging')) {
            card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          }
          const cardBox = card.getBoundingClientRect()
          const frameBox = frame.getBoundingClientRect()
          if (cardBox.width > 0 && cardBox.height > 0) {
            clearScanCard()
            card.dataset.work = 'read'
            card.dataset.workMedia = 'image'
            scannedCard = card
            contactPose('search')
            const travel = point(
              {
                x: frameBox.left + cardBox.left + cardBox.width / 2,
                y: frameBox.top + cardBox.top + cardBox.height / 2
              },
              undefined,
              still
            )
            await wait(travel)
            if (valid() && surface) surface.dataset.resting = 'true'
          }
        }
        return finish(false)
      }
      if (!isTextEditableKind(classifyWorkspaceFile(path)) || !(request.edit || request.read))
        return finish(false)
      const doc = await desk.readDocument({ root }, path)
      if (!valid() || doc?.fileId !== fileId || !doc.version) return finish(false)
      // The edit can arrive while folders unfold. Only the same turn can update this visit.
      const latest = activity()
      if (!latest || latest.session !== request.session || latest.root !== root ||
          latest.work.turn !== request.turn) return finish(false)
      const edit = latest.work.edits.find(
        (item) =>
          item.path === path &&
          (!item.original || item.original.fileId === fileId)
      )
      const passage = await sourcePassage(request, doc.content, edit, doc.version, latest.work.earlierEdits)
      if (!passage || (ready && !await ready) || !valid()) return finish(false)
      const reconstructed = !!request.read && doc.version.changedAt > request.at
      const present = (text: PageText, phase: Paper['phase']) => {
        contactPose(phase==='select'||phase==='erase'||phase==='type'?'edit':'arrow')
        paper.set({
          ...text,
          settled: passage.after,
          root,
          still,
          path,
          fileId,
          phase,
          token: request.token,
          reading: !!request.read && !request.read.match,
          reconstructed,
          title: row.title
        })
      }
      const before = passage.before && !still ? passage.before : undefined
      // A script can confirm the resulting words without proving the file's entire previous state.
      const changed = !!(request.edit || request.read?.match)
      const fresh = !before && !still && changed
      if (opening && !still && !fresh) {
        present(before ?? passage.after, 'open')
        await wait(duration.dissolve)
        if (!valid()) return finish(false)
      }
      present(
        before ?? passage.after,
        before ? 'select' : fresh ? 'fade-in' : changed ? 'changed' : 'read'
      )
      await wait(opening ? duration.reveal : duration.micro)
      if (!valid()) return finish(false)
      if (fresh) {
        await wait(duration.settle)
        if (!valid()) return finish(false)
        present(passage.after, 'changed')
      }
      if (before) {
        await wait(duration.switch + duration.place + duration.hint)
        if (!valid()) return finish(false)
        for (const frame of editFrames(before, passage.after)) {
          if (motionPreference().matches) break
          present(frame, frame.phase)
          await wait(frame.hold)
          if (!valid()) return finish(false)
        }
        present(passage.after, 'changed')
      }
      finish(true)
      await wait(duration.beam)
      if (!signal.aborted && surface) surface.dataset.resting = 'true'
    } catch {
      // A file may move while the tree is opening. Only the recorded excerpt remains reliable.
      finish(false)
    }
  }
  return {
    branch,
    paper,
    point,
    bind(id:string,place:()=>void) {
      if(id===token)align=place
      return ()=>{if(align===place)align=undefined}
    },
    refresh,
    borrow(id:string) {
      if(token!==id)return
      borrowed=true
      retainContact()
      lift()
    },
    realign(at: Contact) {
      if (borrowed || !surface || !current || current.signal.aborted || paper.getSnapshot()?.token!==token) return
      const resting = surface.dataset.resting
      point(at, undefined, true)
      if (resting) surface.dataset.resting = resting
    },
    pause,
    park,
    invalidate,
    locate,
    leave,
    owns: (id: string) => !!token && id === token,
    carry(id: string, at?:Contact) {
      if (token === id) {
        if(at)seedContact(at)
        retainContact()
        park()
      }
    },
    go: () => {
      if (token) send({ kind: 'take', token })
    }
  }
}
