// Two private desktops. The relay only pauses a direction or drops a connection, never reads traffic.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {promisify} from 'node:util'
import {spawn,execFileSync,execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import {randomInt} from 'node:crypto'
import {createRequire} from 'node:module'
import {createServer,connect} from 'node:net'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {engine} from '../identity.mjs'
import {preparePageAgent} from '../page-smoke.mjs'

const local='127.0.0.1'
async function listen(server){
  server.listen(0,local)
  await once(server,'listening')
  return server.address().port
}
function relay(port){
  let held=null
  const links=new Set()
  const proxy=createServer(client=>{
    if(held==='offline')return client.destroy()
    const peer=connect({host:local,port})
    const link={request:client,reply:peer}
    const shut=()=>{client.destroy();peer.destroy();links.delete(link)}
    for(const socket of [client,peer]){
      socket.on('error',shut)
      socket.on('close',shut)
    }
    client.pipe(peer)
    peer.pipe(client)
    links.add(link)
    if(held)link[held].pause()
  })
  return {proxy,
    hold(direction){
      assert.ok(direction==='request'||direction==='reply')
      held=direction
      for(const link of links)link[held].pause()
    },
    cut(){held='offline';for(const link of links)link.request.destroy()},
    open(){held=null}
  }
}

export async function withPairedStudio(dest,exercise){
  const require=createRequire(join(engine,'package.json'))
  const cli=join(engine,'out/cli/runtime/pairing')
  const {exchangeCliPairingCode}=require(join(cli,'environment-pairing-exchange.js'))
  const {addEnvironmentFromPairingCode}=require(join(cli,'environments.js'))
  const {parsePairingCode,encodePairingOffer}=require(join(engine,'out/shared/remote-runtime/pairing/pairing.js'))
  const endpoint=createServer()
  const port=await listen(endpoint)
  await new Promise(resolve=>endpoint.close(resolve))
  const gate=relay(port)
  const home=mkdtempSync('/private/tmp/nv-pair.')
  let child
  try{
    const proxyPort=await listen(gate.proxy)
    const support=join(home,'Library/Application Support/Noven Source')
    const project=join(home,'Island')
    const root=join(home,'projects')
    const tmp=join(home,'tmp')
    for(const folder of [support,project,root,tmp])mkdirSync(folder,{recursive:true})
    const env={
      HOME:home,CFFIXED_USER_HOME:home,ORCA_BACKGROUND_LAUNCH:'1',ORCA_TELEMETRY_DISABLED:'1',
      ORCA_USER_DATA_PATH:support,ORCA_DEV_USER_DATA_PATH:support,ORCA_E2E_USER_DATA_DIR:support,
      ORCA_E2E_HOME_DIR:home,ORCA_SERVE_USER_DATA_PATH:support,TMPDIR:tmp+'/',
      PATH:'/usr/bin:/bin:/usr/sbin:/sbin',SHELL:'/bin/zsh',LANG:'en_US.UTF-8',USER:process.env.USER,
      GIT_CONFIG_GLOBAL:join(home,'.gitconfig'),GIT_CONFIG_NOSYSTEM:'1'
    }
    writeFileSync(env.GIT_CONFIG_GLOBAL,'[user]\n name = Test\n email = tester@example.invalid\n[commit]\n gpgsign = false\n[init]\n defaultBranch = main\n')
    const git=(cwd,...args)=>execFileSync('/usr/bin/git',args,{env,cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
    git(project,'init','--quiet')
    git(project,'commit','-m','Seed','--allow-empty','--quiet')
    if(process.env.NOVEN_TEST_SSH_HOST){
      return await onWindows(process.env.NOVEN_TEST_SSH_HOST,port,async (offer,peer)=>{
        const parsed=parsePairingCode(offer)
        assert.ok(parsed && new URL(parsed.endpoint).hostname===local)
        const endpoint=new URL(parsed.endpoint)
        endpoint.port=String(port)
        const forwarded=encodePairingOffer({...parsed,endpoint:endpoint.toString()})
        const assigned=parsePairingCode(await exchangeCliPairingCode(forwarded))
        assert.ok(assigned)
        endpoint.port=String(proxyPort)
        const pairingCode=encodePairingOffer({...assigned,endpoint:endpoint.toString()})
        const paired=await addEnvironmentFromPairingCode(dest,{name:'同版工作室',pairingCode})
        assert.ok(paired.id)
        try{await exercise({gate,...peer})}finally{gate.cut()}
      })
    }
    preparePageAgent(home,env,'--continuity')
    const counter=join(home,'received-count')
    writeFileSync(counter,'')
    child=spawn(require('electron'),[engine,'--use-mock-keychain','--password-store=basic','--user-data-dir='+support,
      '--serve','--serve-port',String(port),'--serve-bind',local,'--serve-refuse-public','--serve-pairing-address',local,
      '--serve-project-root',project,'--serve-recipe-json'],{cwd:home,env,stdio:['ignore','pipe','ignore']})
    let out=''
    const collect=chunk=>{out+=chunk}
    child.stdout.on('data',collect)
    let offer
    for(let i=0;i<360 && child.exitCode===null;i++){
      for(const row of out.split('\n')){
        if(!row.startsWith('{')||!row.endsWith('}'))continue
        const data=JSON.parse(row)
        if(data.pairingCode){offer=data.pairingCode;break}
      }
      if(offer)break
      await delay(100)
    }
    child.stdout.off('data',collect)
    child.stdout.resume()
    assert.ok(offer,'No pairing offer from the isolated desktop')
    const parsed=parsePairingCode(offer)
    assert.ok(parsed)
    const host=new URL(parsed.endpoint)
    assert.equal(host.hostname,local)
    assert.equal(host.port,String(port))
    const assigned=parsePairingCode(await exchangeCliPairingCode(offer))
    assert.ok(assigned)
    host.port=String(proxyPort)
    const pairingCode=encodePairingOffer({...assigned,endpoint:host.toString()})
    const paired=await addEnvironmentFromPairingCode(dest,{name:'同版工作室',pairingCode})
    assert.ok(paired.id)
    await exercise({gate,root,git,home,project,count:()=>readFileSync(counter,'utf8').length})
  }finally{
    gate.cut()
    gate.proxy.close()
    if(child?.pid&&child.exitCode===null&&!child.signalCode){
      const closed=once(child,'close')
      child.kill('SIGTERM')
      const timer=setTimeout(()=>child.kill('SIGKILL'),12000)
      try{await closed}finally{clearTimeout(timer)}
    }
    if(existsSync(home))rmSync(home,{recursive:true,force:true})
  }
}

// An explicitly selected test computer keeps its normal profile closed to the test.
// The offer and delivery probes travel over this connection, never through the UI logs.
async function onWindows(name,port,exercise) {
  assert.match(name,/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
  const flags=['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8']
  const run=(tool,args)=>execFileSync(tool,[...flags,...args],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}).trim()
  const host=run('ssh',[name,`node -e "console.log(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'noven-verify-')))"`]).replaceAll('\\','/')
  assert.match(host,/^[A-Za-z]:\/(?:[A-Za-z0-9 ._-]+\/)*noven-verify-[A-Za-z0-9]{6}$/)
  const files=['windows-peer.mjs','page-agent.mjs'].map(file=>fileURLToPath(new URL(file,import.meta.url)))
  try{
    run('scp',['-q',...files,name+':'+host+'/'])
    const remote=randomInt(38001,58535)
    const connection=spawn('ssh',[...flags,'-T','-o','ExitOnForwardFailure=yes','-L',local+':'+port+':'+local+':'+remote,
      name,'node "'+host+'/windows-peer.mjs" '+remote],{stdio:['pipe','pipe','inherit']})
    const closed=once(connection,'close')
    const request=async key=>{
      const {stdout}=await promisify(execFile)('ssh',[...flags,name,'node "'+host+'/windows-peer.mjs" '+key],{encoding:'utf8',timeout:12000})
      if(key!=='stop')return JSON.parse(stdout).value
    }
    const incoming=createInterface({input:connection.stdout})[Symbol.asyncIterator]()
    async function read(ms){
      let timer
      try{
        const stop=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('测试电脑没有响应')),ms)})
        const row=await Promise.race([incoming.next(),stop])
        if(row.done)throw new Error('测试电脑已结束')
        const out=JSON.parse(row.value)
        if(out.closed)throw new Error('测试环境提前关闭 '+out.exit+' '+out.notes.join(','))
        return out
      }finally{clearTimeout(timer)}
    }
    try{
      const {offer,root}=await read(85000)
      console.log('已连接独立的另一台电脑，仅使用临时项目和测试助手')
      await exercise(offer,{root,count:()=>request('count'),write:()=>request('write')})
    }finally{
      if(connection.exitCode===null){await request('stop');connection.stdin.end()}
      const timer=setTimeout(()=>connection.kill(),15000)
      try{await closed}finally{clearTimeout(timer)}
    }
  }finally{
    // Detached runtime workers can outlive the command process on Windows. Only this disposable profile owns these binaries.
    const cleanup=`$here=[IO.Path]::GetFullPath('${host}');if((Test-Path -LiteralPath (Join-Path $here 'windows-peer.mjs')) -and ((Split-Path $here -Parent) -eq $env:TEMP)){ $prefix=Join-Path $here 'profile/orcad-artifacts/';Get-CimInstance Win32_Process -Filter 'Name = ''node.exe''' | Where-Object { ($_.ExecutablePath -and $_.ExecutablePath.StartsWith([IO.Path]::GetFullPath($prefix))) -or ($_.CommandLine -like '*${host}/windows-peer.mjs*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }`
    run('ssh',[name,'powershell.exe -NoProfile -NonInteractive -EncodedCommand '+Buffer.from(cleanup,'utf16le').toString('base64')])
    run('ssh',[name,`node -e "const fs=require('node:fs');const path=require('node:path');const dir=path.resolve('${host}');if(path.dirname(dir)!==require('node:os').tmpdir())throw Error('temp');fs.rmSync(dir,{recursive:true,force:true,maxRetries:15,retryDelay:100})"`])
    console.log('另一台电脑上的临时环境已移除')
  }
}
