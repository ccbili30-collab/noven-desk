import { deskFailure, type DeskCause } from '../../protocol/desk-issues.ts'
import { DeskRefusal } from '../canvas/desk-refusal.ts'
import { LayoutConflict } from 'noven-ledger/workspace-board'
import { nativeTrial } from './native-trial.ts'
import { studioCopy } from './words.ts'
import {
  deskNotice,
  deskRoute,
  type DeskIdentity,
  type DeskRequest,
  type DeskReply,
  type HandoffResult
} from '../../protocol/live-desk.ts'
import { PlacementWriteFailed } from '../canvas/layout-session.ts'
import type { DeskCover } from '../canvas/desk-scroll.ts'
import type { Desk } from '../desk.ts'
import { arrangementHistory } from './arrangement-history.ts'
import type { DeskFrame } from '../canvas/desk-context.ts'
import { pendingIntents } from '../canvas/desk-intent.ts'
import { bindDesk, deskAt, type DeskOrigin } from '../canvas/desk-binding.ts'
import { readDesk, placeOnDesk } from '../canvas/desk-arrange.ts'

import type { Paper } from './tree-walk.ts'
import type { WorkPresence } from './work-presence.ts'

type DeskAction = { op: 'enter' | 'leave' | 'take' } | { op: 'handoff'; id: string } | ({ op: 'reply' } & DeskReply)
type Result = { ok?: boolean; active?: string; request?: DeskRequest; outcome?: HandoffResult }
type Reading = ReturnType<typeof readDesk>['receipt']
type Source = () => (DeskIdentity & { message?: string }) | undefined
type Owner = Pick<DeskIdentity,'root'|'directoryId'>
type Bound = { origin: DeskOrigin; source: DeskFrame; directoryId:string }
type Visit = Bound & {
  identity: DeskIdentity
  key: string
  release: () => void
  sequence: number
  running?: {id:string;abort:AbortController;motion:AbortController} | undefined
  offered?: boolean
  receipt?: Promise<Reading | undefined> | undefined
}
const failure = (cause: DeskCause) => deskFailure(cause, document.documentElement.lang.startsWith('zh'))
const issue = failure('deskStop')

/** Route a request by the project and turn that received it. Only the foreground turn can move the pointer. */
export function nativeArrange(
  token: string,
  identity: Source,
  cover: DeskCover,
  presence: WorkPresence
) {
  let desk: Desk | undefined
  const visits = new Map<string,Visit>()
  let foreground: Visit | undefined
  let exposed = false
  let unsubscribe: (() => void) | undefined
  const valid = (trip: Visit) => visits.get(trip.identity.session) === trip
  const trial=nativeTrial(cover)
  const pending = pendingIntents<Bound>()
  const transitions = new Map<string,Promise<void>>()
  function sequence(trip:Visit,action:()=>Promise<void>) {
    const key=trip.identity.directoryId
    const next=(transitions.get(key)??Promise.resolve()).then(action).catch(()=>leave(trip))
    transitions.set(key,next)
    void next.then(()=>{if(transitions.get(key)===next)transitions.delete(key)})
  }
  const post = async (owner: DeskIdentity, action: DeskAction = { op: 'take' }) => {
    const response = await fetch(deskRoute, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-noven-studio': token },
      body: JSON.stringify({ ...owner, ...action })
    })
    if (!response.ok) throw new Error('Inactive window')
    return (await response.json()) as Result
  }
  const available = ({root,directoryId}:Owner) => !!desk?.projects.getSnapshot()
    .some(project => project.root===root && project.directoryId===directoryId && !project.missing)
  const current = (who: Owner) => {
    const project = desk?.projectFocus.getSnapshot()
    return project?.root === who.root && available(who)
      ? desk?.desks.current(project.sessionId, project.root, 'placement')
      : undefined
  }
  const history = arrangementHistory(current)
  const answer = async (
    trip: Visit,
    request: DeskRequest,
    abort: AbortController,
    motion: AbortController
  ): Promise<DeskReply & { reading?: Reading }> => {
    const { id } = request
    const prior = await trip.receipt
    if (abort.signal.aborted || !valid(trip) || !available(trip.identity)) return { id, ok: false, content: issue }
    let visible = current(trip.identity)
    let source = visible ?? trip.source
    if (!visible && source.surface?.refresh) {
      const fresh = await source.surface.refresh().catch(()=>undefined)
      if (!fresh || !valid(trip) || !available(trip.identity) || abort.signal.aborted)
        return { id, ok:false, content:issue }
      visible = current(trip.identity)
      source = visible ?? { ...source, index:fresh.index, surface:{...source.surface,...(fresh.project && {project:fresh.project})} }
    }
    if (visible) trip.source = visible
    const view = deskAt(source, trip.origin, !visible)
    if (!view || !valid(trip)) {
      abort.abort()
      const unsaved = source?.surface && source.surface.writer.get().status !== 'ready'
      return { id, ok: false, content: unsaved ? failure('deskPending') : issue }
    }
    try {
      if (request.action === 'look') {
        const { receipt, data } = readDesk(view, request, prior)
        const selected = request.folder === undefined && data.canvas_layout.some(tile => tile.id === data.selected)
          ? data.selected : undefined
        if (foreground===trip && visible) presence.touch(trip.identity, view, { kind: 'read', folder: request.folder, selected })
        const lastFace = trial.result(view.stamp)
        return { id, ok: true, content: JSON.stringify({ ...data, lastFace }), reading: receipt }
      }
      if ((foreground===trip && trial.state.getSnapshot()) || trip.offered)
        return { id, ok:false, content:failure('deskTrial') }
      if (!prior) return { id, ok: false, content: failure('deskChanged') }
      trip.receipt = undefined
      if (foreground===trip) presence.release()
      if (request.preview) {
        if (foreground!==trip || !visible) return { id,ok:false,content:failure('deskTrial') }
        const target=trial.present(request,prior,view,()=>deskAt(current(trip.identity),trip.origin))
        if (!target) return {id,ok:false,content:failure('deskTrial')}
        trip.offered=true
        presence.touch(trip.identity, view, { kind: 'placed', ids: [target] })
        return {id,ok:true,content:JSON.stringify({status:'preview',saved:false,message:studioCopy.proposed})}
      }
      const handoff = async (): Promise<HandoffResult> => {
        // The handoff is idempotent for this exact press. Never repeat the file write.
        for (let i = 0; i < 2 && valid(trip); i++) {
          const reply = await post(trip.identity, { op: 'handoff', id }).catch(() => undefined)
          if (reply?.outcome) return reply.outcome
        }
        return 'unknown'
      }
      const result = await placeOnDesk(view, request, prior, {
        abort, motion, handoff,
        remember: revert => history.remember(trip.identity,view,revert)
      }, cover)
      if (foreground === trip && visible && !abort.signal.aborted)
        presence.touch(trip.identity, view, {
          kind: 'placed',
          ids: motion.signal.aborted ? [] : result.items
            .filter(tile => !tile.hidden && (!tile.cap || tile.cap === view.cap.id))
            .map(tile => tile.id)
        })
      const receipt = abort.signal.aborted ? { ...result, handedOff: true } : result
      return { id, ok: true, content: JSON.stringify(receipt) }
    } catch (error) {
      const code = (): DeskCause => {
        if (error instanceof PlacementWriteFailed) return error.conflict ? 'deskChanged' : 'deskWrite'
        if (abort.signal.aborted) return 'deskStop'
        if (view.place.writer.get().status !== 'ready') return 'deskPending'
        if (error instanceof DeskRefusal) return error.reason
        if (error instanceof LayoutConflict) return 'deskChanged'
        return 'deskPlan'
      }
      return { id, ok: false, content: failure(code()) }
    }
  }
  const receive = async (trip: Visit, n: number) => {
    await transitions.get(trip.identity.directoryId)
    if (!valid(trip)) return
    const { request, active } = await post(trip.identity)
    if (!request) {
      if (n === trip.sequence && valid(trip) && trip.running && active !== trip.running.id)
        trip.running.abort.abort()
      return
    }
    const abort = new AbortController()
    if (!valid(trip) || trip.running) {
      await post(trip.identity, { op: 'reply', id: request.id, ok: false, content: issue })
      return
    }
    const motion = new AbortController()
    if (!exposed || foreground!==trip) motion.abort()
    trip.running = { id: request.id, abort, motion }
    const { reading, ...reply } = await answer(trip, request, abort, motion).finally(() => {
      if (trip.running?.abort === abort) trip.running = undefined
    })
    const delivery = post(trip.identity, { op: 'reply', ...reply })
    if (reading) {
      // The next request may arrive before this acknowledgement. A cancelled read grants nothing.
      const previous = trip.receipt
      trip.receipt = delivery.then(
        result => result.ok === true && valid(trip) && !abort.signal.aborted ? reading : previous,
        () => previous
      )
      await trip.receipt
    } else await delivery
    if (abort.signal.aborted) leave(trip)
  }
  function detach() {
    foreground?.running?.motion.abort()
    foreground = undefined
  }
  function away() {
    detach()
    trial.reset()
  }
  function leave(trip: Visit) {
    if (!valid(trip)) return
    if (trip === foreground) away()
    visits.delete(trip.identity.session)
    trip.running?.abort.abort()
    trip.release()
    sequence(trip,async ()=>{await post(trip.identity,{op:'leave'})})
  }
  function stop() {
    if (foreground) leave(foreground)
    else trial.reset()
  }
  function enter(who:DeskIdentity, key:string, message?:string) {
    const prior = visits.get(who.session)
    if (prior?.key === key) return prior
    const bound = pending.take(who.session,message)
    if (!bound?.source.surface || bound.source.root!==who.root || bound.directoryId!==who.directoryId || !available(who)) return
    for (const trip of visits.values()) {
      if (trip.identity.session===who.session || !available(trip.identity)) leave(trip)
    }
    const trip:Visit={ ...bound, identity:who, key, sequence:0, release:bound.source.surface.writer.retain() }
    visits.set(who.session,trip)
    sequence(trip,async () => {
      if (valid(trip)) await post(who,{op:'enter'})
    })
    return trip
  }
  function reconcile(channel?: string) {
    const source = identity()
    const who = source && { root:source.root, directoryId:source.directoryId, session:source.session, turn:source.turn }
    const key = who && JSON.stringify(who)
    const changed = key !== foreground?.key
    if (changed) {
      if (!who && foreground) {
        // The author can still decide on a proposed cover after the assistant has finished.
        const finished = foreground
        detach()
        leave(finished)
      } else if (who && foreground && foreground.identity.session !== who.session) away()
      else if(foreground) stop()
      if (who && key) foreground = enter(who,key,source?.message)
    }
    for (const trip of visits.values()) {
      if (channel && channel!==deskNotice && !(changed && foreground===trip)) continue
      void receive(trip, ++trip.sequence).catch(() => trip.running?.abort.abort())
    }
    return channel === deskNotice
  }
  return {
    trial,
    away,
    background(who:DeskIdentity,message:string|undefined,running:boolean) {
      if (!available(who) || foreground?.identity.session===who.session || identity()?.session===who.session) return
      const prior=visits.get(who.session)
      if (prior && (prior.identity.root!==who.root || prior.identity.directoryId!==who.directoryId)) return
      if (!running) {
        if (prior && prior.identity.turn===who.turn) leave(prior)
        return
      }
      if (prior?.identity.turn===who.turn) return
      if (prior) leave(prior)
      if (!message || !who.turn) return
      const trip=enter(who,JSON.stringify(who),message)
      if(trip) void receive(trip,++trip.sequence).catch(()=>leave(trip))
    },
    present(visible: boolean) {
      exposed = visible
      if (!visible) foreground?.running?.motion.abort()
    },
    submitted(root: string, directoryId: string, session: string, message: string, paper: Paper | null) {
      const frame = current({ root, directoryId })
      /* 追问只引用正在看的原件，绝不把逐字变化中的文字当成作者草稿。 */
      const focus = frame && exposed && paper?.root === root
        ? { kind: 'doc' as const, path: paper.path, fileId: paper.fileId, title: paper.title }
        : undefined
      const shown = frame && focus
        ? frame.index.byPath.get(focus.path)?.fileId === focus.fileId ? { ...frame, focus } : undefined
        : frame
      const origin = bindDesk(shown, exposed, cover())
      if (origin && shown) pending.note(session, message, {origin,source:shown,directoryId})
      reconcile('activity')
    },
    withdrawn(session: string, message: string) {
      pending.take(session, message)
    },
    connect(next: Desk) {
      unsubscribe?.()
      desk = next
      const pages = next.desks.subscribe(history.restore)
      const projects = next.projects.subscribe(() => {
        for (const trip of visits.values()) if (!available(trip.identity)) leave(trip)
        history.prune(available)
      })
      unsubscribe=()=>{pages();projects()}
    },
    reconcile,
    stop,
    reset() {
      pending.clear()
      for (const trip of visits.values()) leave(trip)
      away()
    },
    dispose() {
      unsubscribe?.()
      history.prune(()=>false)
      this.reset()
    }
  }
}
