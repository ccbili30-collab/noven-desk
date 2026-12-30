// Exercise the installed private server in a disposable directory with no provider credentials.
import {execFileSync, spawn} from 'node:child_process'
import {join, dirname, basename, delimiter} from 'node:path'
import {existsSync, mkdirSync, writeFileSync, statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const home=dirname(fileURLToPath(import.meta.url))
assert.equal(process.platform,'win32')
assert.equal(dirname(home),tmpdir())
assert.match(basename(home),/^noven-verify-[A-Za-z0-9]{6}$/)
const bin=join(home,'bin')
const support=join(home,'profile')
const seed=join(home,'seed')
const root=join(home,'projects')
const count=join(home,'received-count')
const stopFile=join(home,'stop')
const action=process.argv[2]
if(['count','write','stop'].includes(action)){
  const respond=value=>process.stdout.write(JSON.stringify(value)+'\n')
  if(action==='stop')writeFileSync(stopFile,'')
  if(action==='count')respond({value:statSync(count).size})
  if(action==='write'){
    const page=join(root,'Island','重连后出现.md')
    if(existsSync(dirname(page)))writeFileSync(page,'# 原电脑的记录\n',{flag:'wx'})
    respond({value:existsSync(page)})
  }
  process.exitCode=0
} else {
  await start(Number(action))
}

async function start(port){
assert(Number.isInteger(port)&&port>=1024&&port<65536)
const find=command=>execFileSync('where.exe',[command],{encoding:'utf8'}).trim().split(/\r?\n/)[0]
const cli=dirname(find('orca.cmd'))
const git=find('git.exe')
const win=process.env.SystemRoot
const env={
  SystemRoot:win,WINDIR:win,ComSpec:process.env.ComSpec,PATHEXT:process.env.PATHEXT,
  PATH:[bin,cli,dirname(git),join(win,'System32'),win,join(win,'System32','WindowsPowerShell','v1.0')].join(delimiter),
  USERNAME:process.env.USERNAME,USERPROFILE:home,HOME:home,
  APPDATA:join(home,'Roaming'),LOCALAPPDATA:join(home,'Local'),
  TEMP:join(home,'tmp'),TMP:join(home,'tmp'),CODEX_HOME:join(home,'.codex'),
  ORCA_TELEMETRY_DISABLED:'1',ORCA_USER_DATA_PATH:support,ORCA_SERVE_USER_DATA_PATH:support,
  GIT_CONFIG_GLOBAL:join(home,'.gitconfig'),GIT_CONFIG_NOSYSTEM:'1'
}
for(const sub of [bin,support,seed,root,env.TEMP,env.LOCALAPPDATA,env.APPDATA,env.CODEX_HOME])mkdirSync(sub)
writeFileSync(env.GIT_CONFIG_GLOBAL,'[user]\n name = Local\n email = user@example.invalid\n[init]\n defaultBranch = main\n')
const agent=join(bin,'codex.cmd')
writeFileSync(agent,'@echo off\r\n"'+process.execPath+'" "'+join(home,'page-agent.mjs')+'" --continuity %*\r\n')
writeFileSync(count,'')
const run=(name,args)=>execFileSync(name,args,{env,cwd:seed,encoding:'utf8',windowsHide:true})
assert.equal(run('where.exe',['codex']).trim().toLowerCase(),agent.toLowerCase())
run(git,['init','-q'])
run(git,['commit','--allow-empty','-m','Seed','--quiet'])
const child=spawn(env.ComSpec,['/d','/c','orca','serve','--port',String(port),'--bind','127.0.0.1',
  '--refuse-public','--pairing-address','127.0.0.1','--project-root',seed,'--recipe-json'],
  {env,cwd:home,stdio:['ignore','pipe','pipe'],windowsHide:true})
let paired=false
const respond=value=>process.stdout.write(JSON.stringify(value)+'\n')
createInterface({input:child.stdout}).on('line',line=>{
  if(!paired && line.startsWith('{')){
    try{
      const data=JSON.parse(line)
      if(data.pairingCode){
        paired=true
        respond({offer:data.pairingCode,root})
      }
    } catch { /* A server log is not a pairing message. */ }
  }
})
const notes=new Set()
child.stderr.on('data',part=>{
  // Never forward the server's stream. Only classify startup failures.
  for(const word of ['lock','already','port','command','profile','permission','project','denied','ENOENT','Error']){
    if(part.toString().includes(word))notes.add(word)
  }
})
const closed=once(child,'exit')
const until=Date.now()+300000
let timer
const stop=new Promise(resolve=>{
  timer=setInterval(()=>{if(existsSync(stopFile)||Date.now()>until) resolve()},150)
})
await Promise.race([stop,closed])
clearInterval(timer)
if(child.exitCode===null && child.pid){
  try{run('taskkill.exe',['/PID',String(child.pid),'/T','/F'])}
  catch(error){if(child.exitCode===null)throw error}
}
const [exit]=await closed
respond({closed:true,exit,notes:[...notes]})
}
