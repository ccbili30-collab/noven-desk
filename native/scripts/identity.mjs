import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const engine = join(root, 'engine')
export const profile = JSON.parse(readFileSync(join(root, 'distribution.json'), 'utf8'))
export const patches = ['desktop', 'tests'].map((name) => join(root, 'patches', name + '.patch'))
