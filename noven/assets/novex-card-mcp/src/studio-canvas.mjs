import { callNovenHost } from './bridge-client.mjs'
/**
 * Create a theme in the project the session is working in. Runs the SAME
 * real-directory operation as the canvas button (theme marker + mandatory 草稿 +
 * optional spoke folders), so what the agent reports is what is on disk.
 */
export const novenWorkspaceTheme = (args = {}) => callNovenHost('theme', args)

export const novenWorkspaceAction = (args = {}) => callNovenHost('workspace', args)
export const novenCanvasArrange = (args = {}) => callNovenHost('canvas', { ...args, op: 'arrange' })
export const novenCanvasGetState = (args = {}) => callNovenHost('canvas', { ...args, op: 'get_state' })
export const novenCanvasSetMasthead = (args = {}) => callNovenHost('canvas', { ...args, op: 'set_masthead' })

export const novenCanvasCapture = (args = {}) => callNovenHost('capture', args)
