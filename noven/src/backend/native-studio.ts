import type { DeskGrant } from '../protocol/live-desk.ts'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { inspectStudioAddress } from './studio-address.ts'
import { configureProfile } from './profile.ts'
import { startStudio } from './server.ts'

/**
 * [设计意图] 让原有工作室在同一个桌面程序内独立保存作品，执行助手可单独退出。
 * 复用本机服务与登记簿，只把选目录和废纸篓交还系统。窗口密钥不交给模型。
 * 仅桌面打包启用，普通网页保留原先的窗口准入和资料位置。
 */
const parent = process.parentPort
const requests = new Map<number, { resolve: (value?: string) => void; reject: (error: Error) => void }>()
let nextId = 0
function ask(action: 'pick' | 'trash', path?: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    requests.set(id, { resolve, reject })
    parent.postMessage({ action, id, path })
  })
}

async function run() {
  if (!parent || !process.env.NOVEN_DATA_ROOT) throw new Error('Missing desktop host')
  // [设计意图] 工作室只操作磁盘原件。桌面运行时默认把程序档案虚拟成文件夹，
  // 工程打包后再次打开就可能读进其内部，甚至令整棵树失败。仅在独立文件进程关闭这种解释。
  process.noAsar = true
  configureProfile()
  const token = randomBytes(64).toString('hex')
  let grant:((identity:DeskGrant)=>void)|undefined
  let rpc:ReturnType<typeof import('../intelligence/live-desk.ts').liveDesk>['rpc']|undefined
  let preview: import('../protocol/preview-task.d.ts').PreviewService | undefined
  const tools=new Map<number,AbortController>()
  const studio = await startStudio({
    projectRemoved: root => parent.postMessage({ action: 'projectRemoved', root }),
    previewEnded: (id,unknown)=>parent.postMessage({action:'previewEnded',id,unknown}),
    acceptPreview: handler => { preview = handler },
    acceptTools:(accept,invoke)=>{grant=accept;rpc=invoke},
    web: join(import.meta.dirname, 'web'),
    nativeStudio: token,
    pickDirectory: () => ask('pick'),
    trashItem: async path => { await ask('trash', path) },
  })
  let closing = false
  parent.on('message', ({ data }) => {
    if(data?.action==='offer'){
      grant?.(data.identity)
      return
    }
    if (data?.action === 'cancelTool') {
      tools.get(data.id)?.abort()
      return
    }
    if (data?.action === 'tool' || data?.action === 'previewTask') {
      if (closing || !rpc || !preview || tools.has(data.id)) {
        parent.postMessage({action:'answered',id:data.id,ok:false})
        return
      }
      const abort=new AbortController()
      tools.set(data.id,abort)
      const result = data.action === 'previewTask'
        ? preview(data.body,abort.signal,step=>{
            if(!closing && !abort.signal.aborted)parent.postMessage({action:'previewProgress',id:data.id,step})
          })
        : rpc(data.token,data.body,abort.signal)
      void result.then(
        result=>parent.postMessage({action:'answered',id:data.id,ok:true,result}),
        ()=>parent.postMessage({action:'answered',id:data.id,ok:false})
      ).finally(()=>tools.delete(data.id))
      return
    }
    if (data?.action === 'inspect') {
      void inspectStudioAddress(data.project).catch(() => undefined).then(kind => {
        parent.postMessage({ action:'inspected', id:data.id, kind })
      })
      return
    }
    if (data?.action === 'close') {
      if (closing) return
      closing = true
      for (const call of tools.values()) call.abort()
      for (const request of requests.values()) request.reject(new Error('Window closed'))
      requests.clear()
      void studio.close().then(() => process.exit(0), () => process.exit(1))
      return
    }
    const request = requests.get(data?.id)
    if (!request) return
    requests.delete(data.id)
    if (data.ok !== true) request.reject(new Error('Desktop request failed'))
    else request.resolve(data.path)
  })
  parent.postMessage({ action: 'ready', url: studio.url, token })
}
void run().catch(() => process.exit(1))
