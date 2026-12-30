import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { awaitingFirstProject, ensureMiscProject } from 'noven-ledger'
import { assistantInterface, type SelectProgram } from '../intelligence/interface.ts'
import { projectBridge } from '../intelligence/bridge.ts'
import { shareStudio } from './instance.ts'
import { windowPort } from './profile.ts'
import { restoreProjects } from '../import/projects.ts'
import { restoreConversations } from '../import/conversations.ts'
import { Routes, workRoutes } from './routes.ts'
import { browserHost } from './http.ts'
import { liveDesk } from '../intelligence/live-desk.ts'
import { deskRoute, type DeskGrant } from '../protocol/live-desk.ts'
import { isAuthorizedProjectRoot, projectDirectoryId } from 'noven-ledger'
import { liveProjects } from './workspace/live.ts'

/** Use the same authenticated picker route as the desktop shell. Cancel returns no path. */
async function pickMacFolder(signal: AbortSignal) {
  const script = 'try\nreturn POSIX path of (choose folder)\non error number -128\nreturn ""\nend try'
  const { stdout } = await promisify(execFile)('/usr/bin/osascript', ['-e', script], {signal})
  return stdout.replace(/\n$/, '') || undefined
}

interface LocalOptions {
  readonly projectRemoved?: (root: string) => void
  readonly previewEnded?: (id:string, unknown:boolean) => void
  readonly acceptPreview?: (service: import('../protocol/preview-task.d.ts').PreviewService) => void
  readonly port?: number
  readonly preview?: (notify: (channel: string) => void) => void
  readonly nativeStudio?: string
  readonly acceptTools?: (grant:(identity:DeskGrant)=>void,invoke:ReturnType<typeof liveDesk>['rpc'])=>void
  readonly web: string
  readonly trashItem: (path: string) => Promise<void>
  readonly selectProgram?: SelectProgram
  readonly pickDirectory?: () => Promise<string | undefined>
  readonly reveal?: (path: string) => Promise<void>
}

/** Start one independent creative workspace, with its own listeners and shutdown. */
export function startStudio(options: LocalOptions) {
  return shareStudio(() => launch(options))
}

async function launch(options: LocalOptions) {
  const imported = await restoreProjects().then(() => true, () => {
    console.warn('旧项目清单无法读取，原文件已保留。可继续手作，下次启动会重试。')
    return false
  })
  await ensureMiscProject()
  const addressBook = options.port === undefined ? await windowPort(!!options.pickDirectory) : undefined
  const recovery = !imported ? Promise.resolve({ failed: 1 }) : restoreConversations().catch(error => {
    console.warn('部分旧会话暂时无法读取，原记录已保留', error)
    return { failed: 1 }
  })
  const routes = new Routes()
  const browser = browserHost(options.web, routes, options.trashItem, !!options.nativeStudio)
  let busy = (_root: string, _directory: string | null) => false
  let engine: Promise<ReturnType<typeof import('./engineering/service.ts').engineering>> | undefined
  const getEngine = () => engine ??= import('./engineering/service.ts').then(m => {
      const service = m.engineering(browser.host, () => browser.notify('engineering'), options.previewEnded)
      busy = service.busy
      return service
    })
  options.acceptPreview?.(async (task, signal, progress) => (await getEngine()).preview(task, signal, progress))
  routes.post('/api/engineering', async request => (await getEngine()).handle(request))
  const assistants = assistantInterface(browser.host, browser.notify, recovery, options.selectProgram)
  routes.post('/api/assistants', assistants.handle)
  const live = liveProjects(browser.host, routes, browser.notify)
  const selection = new AbortController()
  const picker = options.pickDirectory ?? (process.platform === 'darwin' ? () => pickMacFolder(selection.signal) : undefined)
  routes.get('/api/studio', async () => Response.json({
    desktop: !!options.pickDirectory,
    ...(options.nativeStudio && { nativeStudio: options.nativeStudio }),
    ...(options.preview && { preview: true }),
    directoryPicker: !!picker,
    firstRun: await awaitingFirstProject(),
  }))
  if (picker) routes.post('/api/pick-directory', async () => Response.json({ path: await picker() }))
  const pending = new Set<Promise<unknown>>()
  let bound: number | undefined
  const desk=options.nativeStudio && options.acceptTools ? liveDesk(browser.notify,async root=>{
    if(await isAuthorizedProjectRoot(browser.host,root)!==root)return null
    return await projectDirectoryId(root)??null
  }) : undefined
  const detach = workRoutes(browser.host, routes, (root, directory) => busy(root, directory), desk, options.projectRemoved)
  if(desk){
    options.acceptTools?.(desk.grant,desk.rpc)
    routes.post(deskRoute,async request=>{
      if(request.headers.get('x-noven-studio')!==options.nativeStudio)return new Response(null,{status:403})
      const data=await request.json()
      if(data?.op==='enter' || data?.op==='leave'){
        if(data.op==='enter')desk.enter(data)
        else desk.leave(data)
        return Response.json({ok:true})
      }
      if(data?.op==='handoff')return Response.json({outcome:await desk.handoff(data)})
      if(data?.op==='reply')return Response.json({ok:desk.reply(data)})
      if(data?.op==='take')return Response.json({request:desk.take(data),active:desk.active(data)})
      return new Response(null,{status:400})
    })
  }
  const bridge = projectBridge(browser.host, live, () => bound,
    async (scope, input) => (await getEngine()).assist(scope, input),desk)
  const server = createServer((req, res) => {
    const send = req.url?.startsWith('/api/noven-spatial-internal/') ? bridge.handle : browser.send
    const job = send(req, res).catch(error => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
      if (error?.name !== 'AbortError') console.error('处理请求失败', error)
    })
    pending.add(job)
    void job.finally(() => pending.delete(job))
  })
  let stopped: Promise<void> | undefined
  async function stop() {
    selection.abort()
    browser.close()
    await (await engine)?.close()
    await assistants.close()
    desk?.dispose()
    bridge.dispose()
    const closed = new Promise<void>(resolve => server.close(() => resolve()))
    server.closeAllConnections()
    await closed
    await Promise.allSettled([...pending, recovery])
    live.dispose()
    detach()
  }
  const close = () => stopped ??= stop()
  try {
    server.listen(options.port ?? addressBook!.port, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('无法打开本机窗口')
    bound = address.port
    await addressBook?.remember(address.port)
    options.preview?.(browser.notify)
    return { ...browser.bind(address.port), port: address.port, close }
  } catch (error) {
    await close()
    throw error
  }
}
