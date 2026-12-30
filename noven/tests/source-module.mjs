import { build } from 'esbuild'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Resolve production import aliases with the product's build settings. */
export async function sourceModule(t,file){
  const temp=await mkdtemp(join(tmpdir(),'noven-check-'))
  t.after(()=>rm(temp,{recursive:true,force:true}))
  const outfile=join(temp,'entry.mjs')
  await build({bundle:true,platform:'node',format:'esm',outfile,entryPoints:[join(import.meta.dirname,'../src',file)]})
  return import(pathToFileURL(outfile))
}
