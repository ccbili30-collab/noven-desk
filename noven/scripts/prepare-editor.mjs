// BlockNote 0.56.0 declares one optional property twice. Keep the same fix as the previous editor,
// scoped to our own install and its declarations. Never modify runtime code or global packages.
import { readFile, writeFile } from 'node:fs/promises'

const file = new URL('../node_modules/@blocknote/core/types/src/blocks/defaultBlocks.d.ts', import.meta.url)
const original = await readFile(file, 'utf8')
const heading = /(readonly isToggleable\?: \{\s+readonly default: false;\s+readonly optional: true;\s+}) \| undefined;/
const next = original.replace(heading, '$1;')
if (next !== original) await writeFile(file, next)
