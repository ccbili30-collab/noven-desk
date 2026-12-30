import {
  novenCanvasArrange,
  novenWorkspaceAction,
  novenCanvasCapture,
  novenCanvasGetState,
  novenCanvasSetMasthead,
  novenWorkspaceTheme,
} from './studio-canvas.mjs'

import { callNovenHost, workspaceTools } from './bridge-client.mjs'

// A planning client needs to know which tools can run without a change.
// The host independently checks the actual request and its live grant.
const readOnly = process.env.NOVEN_SANDBOX_MODE === 'read-only' || process.env.NOVEN_MCP_READ_ONLY === '1'
const readers = new Set(['noven_canvas_get_state'])
if (readOnly) readers.add('noven_canvas_capture')
// These tools exist only on a grant that owns the matching host operation.
const scoped = new Set(['noven_team', 'noven_document', 'noven_engineering'])
const TOOL_DEFINITIONS = [
  {
    name: 'noven_canvas_set_masthead',
    description: 'Change the title, sky and avatar for an existing theme. The project home only has a project title.',
    inputSchema: {
      type: 'object',
      properties: {
        room: { type: 'string', description: 'Project-relative theme folder. Use an empty string for the project home.' },
        title: { type: 'string', description: 'Nonempty display name' },
        skyImagePath: { type: 'string', description: 'Path to local image file (.png/.jpg/.webp) to set as the sky banner (天幕)' },
        avatarImagePath: { type: 'string', description: 'Path to local image file (.png/.jpg/.webp) to set as the masthead avatar (头像)' },
        clearSky: { type: 'boolean', description: 'Clear the custom sky banner' },
        clearAvatar: { type: 'boolean', description: 'Clear the masthead avatar' },
      },
    },
  },
  {
    name: 'noven_canvas_capture',
    description: 'Capture a live screenshot and visible layout details directly from the user\'s already-open Noven PC spatial canvas (or a specific sticker). Prefer this over launching a separate headless Chrome browser.',
    inputSchema: {
      type: 'object',
      properties: {
        projectDir: { type: 'string', description: 'Optional Noven project root directory' },
        stickerId: { type: 'string', description: 'Optional sticker id to capture specifically' },
        path: { type: 'string', description: 'Optional workspace-relative file path of sticker to capture' },
        ...(!readOnly && { outputPath: { type: 'string', description: 'Optional path to save a new image inside this project. Omit to return the image without creating a file.' } }),
      },
    },
  },
]

const handlers = new Map([
  ['noven_canvas_arrange', novenCanvasArrange],
  ['noven_engineering', args => callNovenHost('engineering', args)],
  ['noven_team', args => callNovenHost('team', args)],
  ['noven_document', args => callNovenHost('document', args)],
  ['noven_workspace_action', novenWorkspaceAction],
  ['noven_canvas_get_state', novenCanvasGetState],
  ['noven_canvas_set_masthead', novenCanvasSetMasthead],
  ['noven_workspace_theme', novenWorkspaceTheme],
  ['noven_canvas_capture', novenCanvasCapture],
])

/** Both the stdio server and in-process extensions use this same grant and catalog. */
export async function listTools() {
  return [...TOOL_DEFINITIONS, ...await workspaceTools()]
    .filter(tool => handlers.has(tool.name) && (!readOnly || readers.has(tool.name) || scoped.has(tool.name)))
    .map(tool => readers.has(tool.name) ? { ...tool, annotations: { readOnlyHint: true } } : tool)
}

export async function callTool(name, args) {
  const handle = handlers.get(name)
  if (!handle) return undefined
  try {
    if (readOnly && !scoped.has(name) && (!readers.has(name) || (name === 'noven_canvas_capture' && args.outputPath !== undefined))) {
      throw new Error(`Tool "${name}" requires write permission (current session is read-only).`)
    }
    const data = await handle(args)
    const image = name === 'noven_canvas_capture' && typeof data?.dataUrl === 'string'
      ? /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([a-z0-9+/=\s]+)$/iu.exec(data.dataUrl) : null
    if (image) delete data.dataUrl
    return {
      content: [
        { type: 'text', text: JSON.stringify(data, null, 2) },
        ...(image ? [{ type: 'image', mimeType: image[1], data: image[2] }] : []),
      ],
      isError: data?.ok === false,
    }
  } catch (err) {
    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }) }],
      isError: true,
    }
  }
}
