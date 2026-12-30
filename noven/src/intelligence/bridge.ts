import type { liveDesk } from './live-desk.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { EngineeringHandler } from 'noven-protocol'
import { engineeringEndpoint } from './engineering-tool.ts'
import type { WorkHost } from 'noven-host'
import type { liveProjects } from '../backend/workspace/live.ts'
import { isAuthorizedProjectRoot } from 'noven-ledger'
import { workspaceAction, workspaceCanvas, workspaceToolSpecs } from 'noven-ledger/workspace'
import { installGrants, confirmChange, type BridgeGrant } from './spatial-grants.ts'
import { updateMasthead } from './spatial-masthead.ts'
import { toolSchema } from './tool-schema.ts'

const tools = Object.values(workspaceToolSpecs).map(({ external, description, parameters }) => ({
  name: external, description, inputSchema: toolSchema(parameters),
}))

async function readJsonBody(req: IncomingMessage,limit=4 * 1024 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += buffer.length
    if (bytes > limit) throw new Error('Request too large')
    chunks.push(buffer)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  const value = JSON.parse(raw)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected JSON object')
  return value as Record<string, unknown>
}

function sendNodeJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(payload)
}


/** A worker receives a revocable token for its own project. Browser cookies never grant tool access. */
export function projectBridge(ctx: WorkHost, live: ReturnType<typeof liveProjects>, resolvePort: () => number | undefined,
  engineering: EngineeringHandler,desk?:ReturnType<typeof liveDesk>) {
  const { captures, capture, beginEdit, emitSpatialReload } = live
  const activeTokens = new Map<string, BridgeGrant>()
  const dispose = installGrants(ctx, activeTokens, resolvePort, tools, captures.revoke)
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers.host !== '127.0.0.1:' + resolvePort()) {
      return sendNodeJson(res, 403, { ok: false, error: 'Unauthorized client' })
    }
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const op = pathname.slice('/api/noven-spatial-internal/'.length)
    if(op==='mcp' && desk){
      if(req.method!=='POST')return sendNodeJson(res,405,{error:'Use POST'})
      const bearer=req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{32,100})$/i)?.[1]
      if(!bearer)return sendNodeJson(res,401,{error:'Unauthorized'})
      const abort=new AbortController()
      res.once('close',()=>abort.abort())
      const input=await readJsonBody(req,64*1024).catch(()=>null)
      if(!input)return sendNodeJson(res,400,{error:'Invalid request'})
      const answer=await desk.rpc(bearer,input,abort.signal)
      if(answer===null)return sendNodeJson(res,401,{error:'Inactive'})
      if(!answer){res.writeHead(202);res.end();return}
      return sendNodeJson(res,200,answer)
    }
    if (!['notify', 'capture', 'canvas', 'workspace', 'theme', 'team', 'document', 'engineering'].includes(op)) return sendNodeJson(res, 404, { ok: false, error: 'Not found' })
    const token = req.headers['x-noven-bridge-token']
    const grant = typeof token === 'string' ? activeTokens.get(token) : undefined
    if (!grant || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
      return sendNodeJson(res, 401, { ok: false, error: 'No active bridge authorization' })
    }
    if (req.method !== 'POST') {
      sendNodeJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonBody(req)
    } catch {
      sendNodeJson(res, 400, { ok: false, error: 'Invalid JSON body' })
      return
    }

    const projectDir = grant.root
    const requested = body.projectDir === undefined ? projectDir
      : typeof body.projectDir === 'string' ? await isAuthorizedProjectRoot(ctx, body.projectDir) : undefined
    if (requested !== projectDir || await isAuthorizedProjectRoot(ctx, projectDir) !== projectDir) {
      return sendNodeJson(res, 403, { ok: false, error: 'Bridge project mismatch' })
    }
    if (typeof token !== 'string' || activeTokens.get(token) !== grant) return sendNodeJson(res, 401, { ok: false, error: 'Bridge authorization ended' })
    // The host derives the effect. An executor cannot mark its own write as a read.
    const mutation = op === 'workspace' ? workspaceToolSpecs.workspace_action.external
      : op === 'theme' ? workspaceToolSpecs.create_theme.external
      : op === 'canvas' && body.op !== 'get_state'
        ? body.op === 'set_masthead' ? 'noven_canvas_set_masthead' : workspaceToolSpecs.arrange_canvas.external
        : op === 'capture' && body.outputPath !== undefined ? 'noven_canvas_capture'
        : op === 'notify' ? 'notify' : undefined
    const write = mutation !== undefined
    const authorized = () => activeTokens.get(token) === grant && (!write || grant.canWrite())
    if (!authorized()) return sendNodeJson(res, 403, { ok: false, error: 'Write operation denied by session permission policy' })
    const leave = grant.enter()
    try {
      if (mutation && (!await confirmChange(grant, res, mutation, body) || !authorized()
        || await isAuthorizedProjectRoot(ctx, projectDir) !== projectDir)) {
        grant.failed?.(mutation, body, 'denied')
        return sendNodeJson(res, 403, { ok: false, error: 'Workspace change not authorized' })
      }
      if (op === 'team' || op === 'document' || op === 'engineering') {
        // A child may submit one document to the host, never a general workspace mutation.
        const endpoint = op === 'engineering' ? engineeringEndpoint(grant, engineering) : grant[op]
        if (!endpoint) return sendNodeJson(res, 403, { ok: false, error: op === 'team' ? '只有主助手能调度任务。' : '没有子任务文件授权。' })
        const client = new AbortController()
        const disconnect = () => client.abort()
        res.once('close', disconnect)
        if (res.destroyed) disconnect()
        try {
          const result = await endpoint.execute(body, AbortSignal.any([client.signal, grant.signal]))
          return sendNodeJson(res, 200, { ok: true, ...result })
        } catch (error) {
          return sendNodeJson(res, 400, { ok: false, error: error instanceof Error ? error.message : '调度失败。' })
        } finally {
          res.off('close', disconnect)
        }
      }
      if (op === 'canvas' || op === 'workspace' || op === 'theme') {
        const name = op === 'theme' ? 'create_theme' : op === 'workspace' ? 'workspace_action'
          : body.op === 'set_masthead' ? 'set_masthead' : 'arrange_canvas'
        const finish = write ? beginEdit(projectDir, name, body) : undefined
        try {
          const request = { host: ctx.root, authorized, refs: grant.refs ?? [] }
          const result = op === 'canvas'
            ? body.op === 'set_masthead'
              ? await updateMasthead(ctx.root, projectDir, body, request)
              : await workspaceCanvas(projectDir, body, request)
            : await workspaceAction(ctx.root, projectDir, op === 'theme'
              ? { op: 'create_theme', name: body.name, title: body.title, spokes: body.spokes, exclusive: true }
              : body.op === 'create_theme' ? { ...body, exclusive: true } : body, request)
          if (mutation) grant.saved?.(mutation, result)
          const liveSynced = finish?.(result)
          return sendNodeJson(res, 200, { ok: true, projectDir, ...result,
            ...(op === 'theme' && 'path' in result ? { themePath: result.path } : {}),
            ...(write ? { liveSynced } : {}) })
        } catch (error) {
          if (mutation) grant.failed?.(mutation, body, (error as NodeJS.ErrnoException)?.code === 'EEXIST' ? 'conflict' : 'failed')
          if (op === 'canvas' && body.op === 'set_masthead' && write) emitSpatialReload(projectDir)
          return sendNodeJson(res, 400, { ok: false, error: error instanceof Error ? error.message : 'Workspace operation refused' })
        } finally { finish?.() }
      }
      if (pathname === '/api/noven-spatial-internal/notify') {
        emitSpatialReload(projectDir)
        sendNodeJson(res, 200, { ok: true })
        return
      }

      try {
        const reply = await captures.request(grant, body, authorized, event => capture(projectDir, event))
        if (reply.imagePath) grant.saved?.('capture', reply)
        sendNodeJson(res, 200, reply)
      } catch (error) {
        if (mutation) grant.failed?.(mutation, body, 'failed')
        sendNodeJson(res, 400, { ok: false, error: error instanceof Error ? error.message : 'Capture unavailable' })
      }
    } finally {
      leave()
    }
  }
  return { handle, dispose }
}
