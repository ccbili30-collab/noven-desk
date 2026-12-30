import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'

/** Local process speaking the structured command's stream. No remote agent. */
export async function installReporter(data, duration=300) {
  const program = join(data.home, 'structured-fixture')
  await writeFile(program, `#!${process.execPath}
const {readFileSync}=require('node:fs')
const prompt=readFileSync(0,'utf8')
if(process.argv.includes('--model')||prompt.includes('leaf-2.1'))process.exit(1)
if(!prompt.endsWith('silent'))console.log(JSON.stringify({type:'system',subtype:'init',
  model:prompt.endsWith('bad')?'not a\\nmodel':'leaf-2.1'}))
setTimeout(()=>console.log(JSON.stringify({type:'result',is_error:false,subtype:'success',result:'ready'})),${duration})
`, { mode:0o700 })
  data.agent('install','claude',program)
}
