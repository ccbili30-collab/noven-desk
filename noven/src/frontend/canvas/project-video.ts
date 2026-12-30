import { workspaceFrameUrl } from 'noven-ledger/document-client'
import type {
  MovieCommand, MovieEvent, MovieInput, MovieReply, MovieSource, MovieStatus,
} from '../../protocol/project-video.d.ts'

interface Player {
  element: HTMLVideoElement
  attached?: (present: boolean) => void
  disconnect?: () => void
  take?: () => void
  windowId?: string
  heldFor?: string
  touched?: boolean
  address?: string
}

// A project original owns one clock. The file viewer moves the same element into its stage.
// Scratch attachments and standalone documents have no project grant.
const players = new Map<string, Player>()
const identity = (root: string, path: string, fileId?: string) => JSON.stringify([root, path, fileId])

// Remember positions, never playback, audio or an ability to control a file.
type Bookmark = { time: number; windowId?: string; heldFor?: string }
const bookmarks = new Map<string, Bookmark>()

function playerFor(key: string, src: string, muted: boolean, address: string | undefined) {
  let player = players.get(key)
  if (!player) {
    const element = document.createElement('video')
    element.className = 'nv-fp-video'
    element.playsInline = true
    element.controls = true
    element.muted = muted
    element.preload = 'auto'
    element.src = src
    const saved = address ? bookmarks.get(address) : undefined
    if (saved && saved.time > 0) element.currentTime = saved.time
    const created: Player = { element }
    if (address) created.address = address
    if (saved?.windowId) created.windowId = saved.windowId
    if (saved?.heldFor) created.heldFor = saved.heldFor
    const take = () => {
      if (created.take) created.take()
      else created.touched = true
    }
    for (const event of ['pointerdown','keydown']) element.addEventListener(event,take,true)
    players.set(key, created)
    return created
  }
  return player
}

function release(key: string, player: Player) {
  if (player.disconnect || player.element.parentNode) return
  const { element, address, windowId, heldFor } = player
  if (address && !element.error && element.readyState >= element.HAVE_METADATA && Number.isFinite(element.currentTime)) {
    bookmarks.delete(address)
    bookmarks.set(address, { time: element.currentTime, ...(windowId && {windowId}), ...(heldFor && {heldFor}) })
    const oldest = bookmarks.keys().next().value
    if (bookmarks.size > 12 && oldest) bookmarks.delete(oldest)
  }
  player.element.pause()
  player.element.removeAttribute('src')
  player.element.load()
  players.delete(key)
}

/** Closing a file removes its stage. An active work window keeps its playhead. */
export function mountProjectVideo(host: HTMLElement, root: string, path: string, fileId: string | undefined, src: string, failed: () => void) {
  const key = identity(root, path, fileId)
  const player = playerFor(key, src, false, fileId ? key : undefined)
  const video = player.element
  video.addEventListener('error', failed)
  host.append(video)
  player.attached?.(true)
  if (video.error) failed()
  return () => {
    video.removeEventListener('error', failed)
    if (video.parentNode !== host) return
    video.pause()
    video.remove()
    player.attached?.(false)
    release(key, player)
  }
}

function mediaState(video: HTMLVideoElement): MovieStatus {
  return {
    paused:video.paused, time:video.currentTime,
    duration:Number.isFinite(video.duration) ? video.duration : null,
    failed:!!video.error,
  }
}

function frameReady(video: HTMLVideoElement, signal: AbortSignal) {
  const ready = () => !!video.error || (!video.seeking && video.readyState >= video.HAVE_CURRENT_DATA)
  if (ready()) return Promise.resolve()
  return new Promise<void>((resolve,reject) => {
    const events = new AbortController()
    const finish = () => {
      if (!ready() && !signal.aborted) return
      events.abort()
      if (signal.aborted) reject(signal.reason)
      else resolve()
    }
    for (const name of ['seeked','loadeddata','canplay','error']) {
      video.addEventListener(name, finish, { signal:events.signal })
    }
    signal.addEventListener('abort', finish, {signal:events.signal})
    finish()
  })
}

async function apply(video: HTMLVideoElement, input: MovieInput, signal: AbortSignal) {
  if (input.action === 'reload') video.load()
  await frameReady(video, signal)
  signal.throwIfAborted()
  if (video.error) return input.action === 'look' || input.action === 'reload'
  switch (input.action) {
    case 'play': await video.play(); break
    case 'pause': video.pause(); break
    case 'toggle':
      if (video.paused) await video.play()
      else video.pause()
      break
    case 'seek':
      if (!Number.isFinite(video.duration) || !Number.isFinite(input.time) || input.time < 0 || input.time > video.duration) return false
      if (Math.abs(video.currentTime - input.time) > .001) {
        video.currentTime = input.time
        await frameReady(video, signal)
      }
      break
  }
  return !video.error
}

function draw(context: OffscreenCanvasRenderingContext2D, video: HTMLVideoElement) {
  const { width, height } = context.canvas
  context.fillStyle = '#15191b'
  context.fillRect(0,0,width,height)
  if (!video.videoWidth || video.error || video.readyState < video.HAVE_CURRENT_DATA) return
  const scale = Math.min(width/video.videoWidth, height/video.videoHeight)
  const w = video.videoWidth * scale, h = video.videoHeight * scale
  context.drawImage(video,(width-w)/2,(height-h)/2,w,h)
}

async function jpeg(canvas: OffscreenCanvas, quality: number) {
  const blob = await canvas.convertToBlob({ type:'image/jpeg', quality })
  return new Promise<string>((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** The optional grid is a projection of this video. It owns no URL, audio or playhead. */
export function linkProjectVideo(root: string, directoryId:string, source: MovieSource, port: MessagePort, current: () => boolean, openFile: (following:boolean) => Promise<boolean|undefined>, onClose: () => void) {
  const { file, fileId, id, width, height } = source
  const key = identity(root,file,fileId)
  const address = fileId ? key : JSON.stringify([directoryId,id,key])
  const player = playerFor(key, workspaceFrameUrl({root},file,{fileId}), true, address)
  const video = player.element
  player.windowId = id
  // Using native controls before a tool connects is also a take-over.
  if (player.touched) {
    player.heldFor = id
    delete player.touched
  } else if (player.heldFor !== id) delete player.heldFor
  const life = new AbortController()
  const send = (message: MovieEvent) => { if (!life.signal.aborted) port.postMessage(message) }
  let control: 'person' | 'assistant' = player.heldFor ? 'person' : 'assistant'
  let operation: {request:string;controller:AbortController} | undefined
  let screen: OffscreenCanvasRenderingContext2D | null = null
  let next = 0, sampleAt = 0, saving = false, serial = 0, inFlight = false
  let pendingPaint=false
  const paint = () => {
    if (!screen || !current() || video.seeking || video.readyState<video.HAVE_CURRENT_DATA || !video.videoWidth || video.error) return
    if (inFlight){pendingPaint=true;return}
    pendingPaint=false
    draw(screen, video)
    // Archive occasional frames only in a visible grid. The displayed picture never waits for encoding.
    const at = performance.now()
    if (!saving && at >= sampleAt) {
      saving = true
      sampleAt = at + 500
      const observed = screen
      void jpeg(screen.canvas,.72).then(data => {
        if (screen === observed && current()) send({kind:'sample',jpeg:data})
      }, () => {}).finally(() => { saving = false })
    }
    // The two frames can live in different renderer processes. Transfer pixels only, never
    // control of the other process's display surface. Drop late frames instead of queuing.
    const image = screen.canvas.transferToImageBitmap()
    const event: MovieEvent = {kind:'pixels', serial, image}
    inFlight = true
    port.postMessage(event,[image])
  }
  const display = (generation: number) => {
    if (next) video.cancelVideoFrameCallback(next)
    next = 0
    serial = generation
    inFlight = false
    pendingPaint=false
    screen = serial ? new OffscreenCanvas(width,height).getContext('2d',{alpha:false}) : null
    if (!screen) return
    sampleAt = 0
    const refresh = () => {
      paint()
      if (screen && current()) next = video.requestVideoFrameCallback(refresh)
    }
    refresh()
  }
  async function capture(input: MovieInput, by: typeof control,request:string): Promise<MovieReply> {
    if (by !== control) return {problem:'taken'}
    operation?.controller.abort()
    const action = operation = {request,controller:new AbortController()}
    const signal = AbortSignal.any([life.signal, action.controller.signal, AbortSignal.timeout(10000)])
    try {
      if (!current()) return {problem:'detached'}
      if (!await apply(video, input, signal)) return {problem:'media'}
      if (signal.aborted || !current()) return {problem:'detached'}
      const picture = new OffscreenCanvas(width,height)
      const context = picture.getContext('2d',{alpha:false})
      if (!context) return {problem:'media'}
      draw(context, video)
      const media = mediaState(video)
      paint()
      const data = await jpeg(picture,.86)
      if (signal.aborted || !current()) return {problem:'detached'}
      return {media,jpeg:data}
    } catch {
      return { problem:signal.aborted ? 'detached' : 'media' }
    } finally {
      if (operation === action) operation = undefined
    }
  }
  function take() {
    if (control === 'person') return
    player.heldFor = id
    if (!current()) return
    control = 'person'
    operation?.controller.abort()
    send({kind:'take'})
  }
  function disconnect() {
    if (life.signal.aborted) return
    life.abort()
    display(0)
    port.close()
    onClose()
    if (player.disconnect === disconnect) {
      delete player.take
      delete player.attached
      delete player.disconnect
      release(key,player)
    }
  }
  const previous = player.disconnect
  player.disconnect = disconnect
  previous?.()
  for(const name of ['loadeddata','seeked','ended']){
    video.addEventListener(name,paint,{signal:life.signal})
  }
  player.take = take
  // The pointer follows the actual image bounds even when the two panes trade places.
  const locate = new ResizeObserver(() => {
    if (!video.isConnected || !current()) return
    const box = video.getBoundingClientRect()
    if (box.width && box.height) send({kind:'file',visible:true,target:{x:box.left+12,y:box.top+10}})
  })
  life.signal.addEventListener('abort', () => locate.disconnect(), {once:true})
  player.attached = visible => {
    locate.disconnect()
    send({kind:'file',visible})
    if (visible) {
      locate.observe(video)
      locate.observe(document.documentElement)
    }
  }
  player.attached(video.isConnected)
  port.onmessage = ({data}: MessageEvent<MovieCommand>) => {
    if (data.kind === 'close' || !current()) return disconnect()
    if (data.kind === 'openFile') {
      if (video.isConnected) player.attached?.(true)
      else void openFile(data.following).then(opened => {
        if (!opened) send({kind:'unavailable'})
      }, () => send({kind:'unavailable'}))
      return
    }
    if (data.kind === 'control') {
      // A person may have used the same visible file while another chat was selected.
      if (player.heldFor === id && data.by === 'assistant') {
        control = 'person'
        operation?.controller.abort()
        send({kind:'take'})
        return
      }
      delete player.heldFor
      if (control !== data.by) operation?.controller.abort()
      control = data.by
    } else if (data.kind === 'screen') display(data.serial)
    else if (data.kind === 'painted' && data.serial === serial) {
      inFlight = false
      if (pendingPaint) paint()
    }
    else if(data.kind==='cancel'&&operation?.request===data.request)operation.controller.abort()
    else if (data.kind === 'request' && data.movie.id === id) {
      const {request, input, by} = data.movie
      void capture(input, by,request).then(reply => send({kind:'reply',request,reply}))
    }
  }
  return disconnect
}
