import { intelligenceFor } from 'noven-protocol'
import { createInventoryReader, requestProject } from 'noven-ledger'
import { registerWorkspaceService } from 'noven-ledger/workspace'
import { serveDocument, type ConfirmPlacement } from '../workbench/documents.ts'
import { serveFrame } from '../workbench/frames.ts'
import { serveAnnotations } from '../workbench/annotation-route.ts'
import { serveImport } from './workspace/import.ts'
import { withProjectRegistration } from './workspace/project-queue.ts'
import { serveProjects } from './workspace/projects.ts'
import { serveInventory } from './workspace/tree.ts'
import { applyFolderOp } from './workspace/workspace-actions.ts'
import { serveAppearance } from '../appearance/routes.ts'
import { serveSpatialMedia } from './spatial-media.ts'
import { serveAsset } from './assets.ts'
import type { WorkHost } from './host.ts'

type Handler = (request: Request) => Promise<Response>

/** A path has one owner. Both the web preview and the desktop pass through this table. */
export class Routes {
  private readonly table = new Map<string, Handler>()

  private add(path: string, methods: string[], handler: Handler): void {
    for (const method of methods) {
      const key = method + ' ' + path
      if (this.table.has(key)) throw new Error('Duplicate route: ' + key)
      this.table.set(key, handler)
    }
  }

  get(path: string, handler: Handler): void { this.add(path, ['HEAD', 'GET'], handler) }
  post(path: string, handler: Handler): void { this.add(path, ['POST'], handler) }
  both(path: string, handler: Handler): void {
    this.get(path, handler)
    this.post(path, handler)
  }

  async handle(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    const method = request.method
    const route = this.table.get(method + ' ' + path)
    if (!route) return new Response(null, { status: 404 })
    return route(request)
  }
}

/** Install a single set of original-file operations for both people and tools. */
export function workRoutes(host: WorkHost, routes: Routes, busy: (root: string, directory: string | null) => boolean, confirmPlacement?: ConfirmPlacement, onRemoved?: (root: string) => void): () => void {
  const inventory = createInventoryReader()
  routes.get('/api/noven-assets', serveAsset)
  routes.get('/api/noven-projects', request => serveProjects(request, host, busy))
  routes.post('/api/noven-projects', request => withProjectRegistration(() => serveProjects(request, host, busy, onRemoved)))
  routes.both('/api/noven-workspace/files', request => serveInventory(request, host, inventory))
  routes.post('/api/noven-import', request => serveImport(request, host))
  routes.both('/api/noven-annotations', request => serveAnnotations(request, host))
  routes.get('/api/noven-frame', request => serveFrame(request, host))
  routes.both('/api/noven-doc', request => serveDocument(request, host.root, address => requestProject(address, host), confirmPlacement))
  routes.both('/api/noven-spatial/media', request => serveSpatialMedia(request, host))
  for (const part of ['', '/asset', '/audio-asset', '/video-asset']) {
    routes.both('/api/noven-appearance' + part, request => serveAppearance(request, host))
  }
  return registerWorkspaceService(host.root, {
    folderOp: applyFolderOp,
    submitted: id => intelligenceFor(host.root)?.submitted?.(id),
    report: (id, summary) => intelligenceFor(host.root)?.report?.(id, summary),
  })
}
