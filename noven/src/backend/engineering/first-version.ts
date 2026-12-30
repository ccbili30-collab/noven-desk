import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {entryInfo,projectDirectoryId} from 'noven-ledger'
import {localEnvironment} from './native.ts'

const exec=promisify(execFile)

/** Only for a freshly created directory. A private, absent index keeps other applications' staged files untouched. */
export async function initialiseProject(root:string,directoryId:string|undefined){
  const admin=join(root,'.git')
  const current=async()=>!!directoryId&&await projectDirectoryId(root)===directoryId
  const global=process.platform==='win32'?'NUL':'/dev/null'
  const env={...localEnvironment(),GIT_TERMINAL_PROMPT:'0',LC_ALL:'C'}
  const options={cwd:root,timeout:12000,windowsHide:true,maxBuffer:8192}
  try {
    if(!await current()||await entryInfo(admin))return {gitReady:false}
    await exec('git',['init','--quiet','--template=','--initial-branch=main','.'],{
      ...options,env:{...env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:global},
    })
    if(!await current()||!(await lstat(admin)).isDirectory())return {gitReady:false}
  }catch{
    return {gitReady:false}
  }
  const proof=await projectDirectoryId(admin)
  const initial={...env,GIT_INDEX_FILE:join(admin,'initial-'+randomUUID())}
  const run=async(...args:string[])=>{
    if(!proof||!await current()||await projectDirectoryId(admin)!==proof)throw new Error('checkout changed')
    return (await exec('git',['-c','user.useConfigOnly=true','-c','core.fsmonitor=false',...args],{...options,env:initial})).stdout.trim()
  }
  try {
    const tree=await run('write-tree')
    const first=await run('commit-tree',tree,'-m','Initial commit')
    // Create only a missing reference. Never replace a concurrent first commit.
    await run('update-ref','refs/heads/main',first,'')
    if(await run('rev-parse','--verify','HEAD')!==first)throw new Error('branch changed')
    return {gitReady:true}
  }catch(error){
    const author=/identity unknown|user\.name|user\.email|auto-detection is disabled/i.test(error instanceof Error?error.message:'')
    return {gitReady:true,firstVersionIssue:author?'author':'commit'}
  }
}
