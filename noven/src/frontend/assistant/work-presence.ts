import { sendJourney } from './send-journey.ts'
import { isSeat, type Passage, type SendSeat } from '../../controls/motion/send-flight.ts'
import { phaseTip } from '../../controls/motion/work-glyph.ts'
import { contactPose, forgetContact, lastPaper, pointOfContact, retainContact } from '../../controls/motion/work-motion.ts'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import type { DeskIdentity } from '../../protocol/live-desk.ts'
import type { DeskView } from '../canvas/desk-binding.ts'
import { visibleSpot, type DeskCover } from '../canvas/desk-scroll.ts'
import { physicalDesk } from '../canvas/physical-desk.ts'
import { sourcePath } from '../canvas/desk-context.ts'
import { edgeSpot, indicate, type Spot } from './work-spot.ts'
import type { Target } from './work-targets.ts'

type Contact =
  | { kind: 'read'; folder: string | undefined; selected: string | undefined }
  | { kind: 'placed'; ids: string[] }

type Reference =
  | { path: string; fileId: string }
  | { scope: string; cap: string; tile?: { id: string; fileId: string; source: string } }
const who = (id: Pick<DeskIdentity, 'root' | 'turn' | 'session'>) =>
  JSON.stringify([id.root, id.session, id.turn])
const file = (ref: Reference) => 'path' in ref
const attr = (key: string, value: string) => '[data-' + key + '="' + CSS.escape(value) + '"]'

/** Keep a single direction for the whole native room. References are checked again at presentation time.
 * A speech bubble or a gesture can be discarded without touching the underlying conversation. */
export function workPresence(
  cover: DeskCover,
  onCue: (speaking: boolean) => () => void,
  read: (activity: StudioActivity) => void,
  post: (part: Passage) => void,
  currentTurn: () => string | undefined,
  follow: (activity: StudioActivity, origin: ReturnType<typeof pointOfContact>) => void
) {
  const journey = sendJourney(post)
  /* 只有这个前台会话刚发出的消息能带人进入文件。退出后同一轮不再自动进入。 */
  let followNextAction: { key: string; message: string } | undefined
  let tracking = false
  let owner = '',
    live = false,
    visible = false,
    placed = false
  let anchor: Reference | undefined
  let current: ReturnType<typeof indicate> | undefined
  let saying: string | undefined
  let pending: StudioActivity | undefined
  const seen = new Set<string>()
  // A fast reply can beat the inspection of its first tool. Never infer freshness
  // from a timestamp alone: require this session's observed turn or local submission.
  const sent = new Map<string, { origin: SendSeat | undefined; follow: boolean }>()
  // [Design intent] The send control becomes the hand as soon as input is accepted. The
  // running turn takes over this flight by message ID even when launch takes a while.
  // A visual admission never grants work access or borrows another message's position.
  function admitted(message: string) {
    const pendingSend = sent.get(message)
    const origin = pendingSend?.origin
    if (!pendingSend || !origin || live || journey.pending()) return
    // A message can be claimed later, but its take-off can only be spent once.
    pendingSend.origin = undefined
    if (!visible) return
    journey.cancel()
    release()
    forgetContact()
    contactPose('busy')
    journey.start(origin, message)
  }
  function depart(message?: string) {
    if (!message) return false
    const pendingSend = sent.get(message)
    if (!pendingSend) return false
    followNextAction = pendingSend.follow && visible && !document.hidden ? { key: owner, message } : undefined
    const from = pendingSend.origin
    sent.delete(message)
    if (message === journey.pending()) journey.claim()
    else if (from && visible) journey.start(from)
    return true
  }
  let started: string | undefined
  function release() {
    journey.join()
    current?.clear()
    current = undefined
    saying = undefined
    pending = undefined
  }
  function reset(key = '', message?: string) {
    retainContact()
    if (!key || !journey.pending() || (message && journey.pending() !== message)) {
      journey.cancel()
      release()
    }
    forgetContact()
    contactPose()
    /* 命令和画布分开送达。两次汇报之间的空档可以清除指针，保留这一轮的首次跟随。 */
    if (key && followNextAction?.key !== key) followNextAction = undefined
    live = placed = false
    anchor = undefined
    owner = key
    seen.clear()
    if (!key) started = undefined
  }
  function point(ref: Reference): Spot | undefined {
    if ((!visible && !tracking) || document.hidden) return
    const frame = document.querySelector<HTMLIFrameElement>('iframe.nv-sp-frame')
    const doc = frame?.contentDocument
    if (!doc) return
    const panel = document.querySelector<HTMLElement>('.nv-sp-focus-panel')
    if (file(ref)) {
      if (panel?.dataset.workPath === ref.path)
        return panel.dataset.workFile === ref.fileId ? visibleSpot(panel, cover) : undefined
      if (!panel) {
        const source = attr('source-path', ref.path)
        const cards = doc.querySelectorAll<HTMLElement>(
          'article.sticker' + source + ':not(.morph-out)'
        )
        // If the inspector and the board disagree about a reused path, even a visible tree row is ambiguous.
        if (Array.from(cards).some((card) => card.dataset.sourceId !== ref.fileId)) return
        for (const card of cards) {
          const found = visibleSpot(card, cover)
          if (found) return found
        }
      }
      return visibleSpot(
        document.querySelector<HTMLElement>(
          '.nv-stree-row' + attr('entry-path', ref.path) + attr('entry-id', ref.fileId)
        ),
        cover
      )
    }
    const grip = physicalDesk.get(doc)
    const here = grip?.describe()
    if (panel || !here || here.busy || here.scope !== ref.scope || here.cap !== ref.cap) return
    if (ref.tile) {
      const node = grip?.element(ref.tile.id)
      if (
        node?.dataset.sourceId !== ref.tile.fileId ||
        (node.dataset.sourcePath || node.dataset.folderPath) !== ref.tile.source
      )
        return
      return visibleSpot(node, cover)
    }
    return visibleSpot(
      doc.querySelector<HTMLElement>('.capsule.active,#hall-id h1,#folder-path'),
      cover
    )
  }
  function show(
    ref: Reference | undefined,
    badge: string,
    reply?: NonNullable<StudioActivity['work']['speech']>,
    activity?: StudioActivity
  ) {
    release()
    try {
      if (!visible || document.hidden) return
      const spot = (ref && point(ref)) || (!ref || reply ? edgeSpot(cover) : undefined)
      if (spot) {
        current = indicate(
          spot,
          badge,
          cover,
          onCue,
          reply,
          () => live,
          activity ? () => read(activity) : undefined,
          activity?.root
        )
        if (current.update) saying = reply?.id
      }
    } catch {
      // A closed or discarded document must never turn a successful tool call into a failure.
      release()
    }
  }
  function touch(identity: DeskIdentity, view: DeskView, contact: Contact) {
    const key = who(identity)
    if (owner !== key) reset(key)
    live = true
    const folder = contact.kind === 'read' ? contact.folder : undefined
    const fileId = folder && view.frame.index.byPath.get(folder)?.fileId
    const ids = contact.kind === 'placed' ? contact.ids : undefined
    const lead =
      contact.kind === 'read'
        ? contact.selected
        : contact.ids.length === 1
          ? contact.ids[0]
          : lastPaper()
    const item =
      lead && (!ids || ids.includes(lead)) ? view.frame.tiles.find((t) => t.id === lead) : undefined
    const source = sourcePath(item)
    const fileIdBefore = item?.portalTarget?.fileId ?? item?.fileId
    const tile =
      item && source && fileIdBefore ? { id: item.id, source, fileId: fileIdBefore } : null
    const page = { scope: view.place.scope, cap: view.cap.id }
    const label: Reference =
      fileId && folder ? { path: folder, fileId } : tile ? { ...page, tile } : page
    contactPose(ids?'arrow':'search')
    if (ids) {
      release()
      placed = true
      anchor = label
      if (view.onDesk && tile) show(label, 'check')
      return
    }
    // A full-page read points at the page. The reply still belongs to the selection at send time.
    if (!placed) anchor = label
    if (view.onDesk) show(view.only || file(label) ? label : page, 'eye')
  }
  function reflect(
    activity: StudioActivity,
    targets: ReadonlyMap<string, Target>,
    dismissed: boolean,
    since: number,
    onCanvas: boolean
  ) {
    const { root, session, work } = activity
    if (tracking) return
    // The layout can publish a new turn before the previous read receipt has finished rendering.
    const activeTurn = currentTurn()
    // A synchronous answer may be delivered after the work view was reset but before
    // its layout changed. Only the still-unclaimed draft can prove that exception.
    if (activeTurn && activeTurn !== work.turn && !(work.message && sent.has(work.message))) return
    const key = who({ root, session, turn: work.turn })
    if (journey.pending() && !work.message && (!work.turn || owner === key && !work.working) &&
        !work.end && !work.stopping) return
    if (!work.turn) {
      if (!journey.pending()) reset()
      return
    }
    if (owner !== key) reset(key, work.message)
    const submitted = depart(work.message)
    const witnessed = started === work.turn
    if (witnessed) started = undefined
    if (dismissed || work.end || work.stopping) {
      journey.cancel()
      release()
      followNextAction = undefined
      live = false
      return
    }
    if (visible) contactPose(phaseTip(work))
    if (followNextAction?.key === key && visible && !document.hidden && !work.waiting && (!work.step?.desk || work.step.failed) &&
        work.watchCount) {
      followNextAction = undefined
      release()
      follow(activity, pointOfContact())
      return
    }
    if (work.working || work.waiting || submitted || witnessed) live = true
    if (!live) return
    if (visible) journey.hold()
    const steps = [work.step, ...(work.parallel ?? [])].filter(s=>s?.agent===undefined)
    // Never map a folded folder or a replaced file to a more precise target than the receipt gives us.
    const active = steps.find((step) => step && !step.failed && step.paths.length && !step.desk)
    let indicated = false
    for (const [path, target] of targets) {
      if (target.path !== path || target.light === 'changed' || target.light === 'failed') continue
      const step = target.active
        ? steps.find((s) => s && !s.failed && s.paths.includes(path))
        : null
      const event =
        step ?? (target.light === 'saved' ? work.edits.find((e) => e.path === path) : work.read)
      if (!event || !event.id) continue
      const id = JSON.stringify([event.id, target.light, work.waiting])
      if (seen.has(id)) continue
      seen.add(id)
      if (
        indicated ||
        (active && active !== step) ||
        (saying && saying === work.speech?.id && !work.waiting)
      )
        continue
      indicated = true
      anchor = { path, fileId: target.fileId }
      const icon = work.waiting
        ? 'clock'
        : target.light === 'write'
          ? 'edit'
          : target.light === 'saved'
            ? 'check'
            : target.light === 'tool'
              ? 'assistant'
              : 'eye'
      show(anchor, icon)
    }
    const aside = work.aside
    if (!work.speech && aside) seen.add('legacy:' + aside.text)
    if (!work.working && !work.speech && work.reply && seen.has('legacy:' + work.reply)) {
      live = false
      journey.finish(() => current?.lift())
      return
    }
    const speech =
      work.speech ??
      (work.working && aside
        ? { ...aside, writing: false, clipped: false }
        : !work.working && work.reply
          ? { id: 'reply', text: work.reply, at: Date.now(), writing: false, clipped: false }
          : undefined)
    if (work.waiting) {
      if (saying || pending) show(anchor, 'clock')
      return
    }
    if (!work.working && !speech?.writing) {
      live = false
      retainContact()
      journey.finish(() => current?.lift())
    }
    if (
      !speech ||
      !onCanvas ||
      !visible ||
      speech.at < since ||
      (!work.speech && work.events?.some((event) => event.at > speech.at))
    ) {
      if ((!live || saying || pending) && !journey.landing()) release()
      return
    }
    const id = 'speech:' + speech.id
    if (saying === speech.id) {
      current?.update?.(speech)
      return
    }
    if (seen.has(id)) return
    show(anchor, 'chat', speech, activity)
    if (saying) seen.add(id)
    else if (!cover() && work.speech) pending = activity
  }
  return {
    contact(target:Target) {
      return point({path:target.path,fileId:target.fileId})
    },
    origin(target?:Target) {
      if(target) return point({path:target.path,fileId:target.fileId})?.at
    },
    dock(value:unknown) {
      journey.dock(value,tracking || !!current)
    },
    admitted,
    submitted(message: string, withdrawn: boolean, origin?: unknown) {
      if (withdrawn) {
        if (followNextAction?.message === message) followNextAction = undefined
        if (journey.pending() === message) journey.cancel()
        sent.delete(message)
      }
      else {
        sent.set(message, { origin: isSeat(origin) ? origin : undefined, follow: !document.hidden })
        if (sent.size > 128) sent.delete(sent.keys().next().value!)
      }
    },
    stay() {
      followNextAction = undefined
      for (const pendingSend of sent.values()) pendingSend.follow = false
    },
    began(root: string, session: string, turn: string, message?: string) {
      const key = who({ root, session, turn })
      if (owner !== key) reset(key, message)
      started = turn
      depart(message)
    },
    present(exposed: boolean, following = false) {
      if(visible===exposed && tracking===following)return
      visible = exposed
      tracking = following
      if (tracking) {
        followNextAction = undefined
        release()
        journey.hold()
      } else if (!visible) {
        followNextAction = undefined
        journey.cancel()
        release()
        forgetContact()
      } else if(live) journey.hold()
    },
    settle(detach: () => void) {
      live = false
      journey.finish(detach)
    },
    reposition() {
      current?.resize()
      const activity = pending
      const speech = activity?.work.speech
      if (activity && speech && cover() && visible) {
        show(anchor, 'chat', speech, activity)
        if (saying) seen.add('speech:' + speech.id)
      }
    },
    touch,
    reflect,
    release,
    // Stopping one turn must not consume later queued messages in this same chat.
    halt() {
      const first = journey.pending()
      if (first) sent.delete(first)
      followNextAction = undefined
      reset()
    },
    idle() {
      if (!journey.pending()) reset()
    },
    reset() {
      followNextAction = undefined
      sent.clear()
      reset()
    }
  }
}
export type WorkPresence = ReturnType<typeof workPresence>
