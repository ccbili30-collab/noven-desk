/** The external process serves the bundled manual. Only the desktop host accesses projects. */
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROTOCOL_VERSION = '0.3.39'

const MCP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_ROOT = join(MCP_ROOT, 'docs')

export const LIVE_RESOURCES = [
  {
    uri: 'novex://docs/protocol',
    name: 'Novex Frontend Card Public Protocol (v0.3.39)',
    description: 'Complete public specification for single-HTML & multi-file .novex.zip frontend cards, window.NovexStage API, structure.json v2, and 6 production red lines.',
    mimeType: 'text/markdown',
    filePath: join(DOCS_ROOT, 'protocol.md'),
  },
  {
    uri: 'novex://docs/types',
    name: 'NovexStage TypeScript Declarations (v0.3.39)',
    description: 'Public TypeScript interfaces for window.NovexStage injected by Novex runtimes.',
    mimeType: 'text/typescript',
    filePath: join(MCP_ROOT, 'templates/multi-file-vite/novex-stage.d.ts'),
  },
  {
    uri: 'novex://docs/skill',
    name: 'Novex Card Builder Skill Guide',
    description: 'Working with interactive cards through the current Noven workspace grant.',
    mimeType: 'text/markdown',
    filePath: join(MCP_ROOT, 'SKILL.md'),
  },
]

export async function readLiveResource(uri) {
  const normalized = uri === 'novex://docs/stage-bundle-protocol' ? 'novex://docs/protocol' : uri
  const entry = LIVE_RESOURCES.find((r) => r.uri === normalized)
  if (!entry) throw new Error(`Unknown resource URI: ${uri}`)
  const text = await readFile(entry.filePath, 'utf-8')
  return { uri: entry.uri, mimeType: entry.mimeType, text }
}
