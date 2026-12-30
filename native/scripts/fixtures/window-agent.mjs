import assert from 'node:assert/strict'
import { writeFileSync,readFileSync,existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export function windowTool(config,notify,turnId,all=false){
  const url=config['mcp_servers.noven.url']
  const authorization=config['mcp_servers.noven.http_headers']?.authorization
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/api\/noven-spatial-internal\/mcp$/)
  assert(authorization)
  let id=0
  const rpc=async(method,params={})=>{
    const response=await fetch(url,{method:'POST',redirect:'error',headers:{authorization,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params})})
    assert.equal(response.status,200)
    return (await response.json()).result
  }
  const run=async(args,fail=false)=>{
    const item={id:'window-'+id,type:'mcpToolCall',server:'noven',tool:'noven_window',arguments:args}
    const journal=notify && (all || (!fail && (args.save || args.copy || args.record)))
    if(journal)notify('item/started',{turnId,item:{...item,status:'inProgress'}})
    const result=await rpc('tools/call',{name:'noven_window',arguments:args})
    if(journal)notify('item/completed',{turnId,item:{...item,status:result.isError?'failed':'completed',result}})
    const meta=JSON.parse(result.content[0].text)
    assert.equal(!!result.isError,fail,JSON.stringify(meta))
    if(fail){
      assert.equal(result.content.length,1)
      return
    }
    if(!args.record){
      const image=result.content[1]
      assert.equal(image.type,'image')
      assert.equal(image.mimeType,'image/png')
      const bytes=Buffer.from(image.data,'base64')
      assert.equal(bytes.readUInt32BE(16),meta.region.width)
      assert.equal(bytes.readUInt32BE(20),meta.region.height)
      if(args.save)assert.ok(readFileSync(meta.path).equals(bytes))
      return {meta,bytes}
    }
    return meta
  }
  return {rpc,run}
}
export async function exerciseWindowTool(config,notify,turnId){
  const {rpc,run}=windowTool(config,notify,turnId)
  assert.equal((await rpc('tools/list')).tools.filter(x=>x.name==='noven_window').length,1)
  const {meta:{window,region:full},bytes}=await run({})
  assert.deepEqual(full,{x:0,y:0,...window})
  writeFileSync(new URL('full.png',import.meta.url),bytes)
  const {meta:part,bytes:cut}=await run({x:11,y:12,width:175,height:99,save:true})
  assert.deepEqual(part.region,{x:11,y:12,width:175,height:99})
  writeFileSync(new URL('part.png',import.meta.url),cut)
  const {meta:spot,bytes:point}=await run({x:11,y:12})
  assert.deepEqual(spot.region,{x:0,y:0,width:112,height:113})
  assert.equal(spot.point.rgb.length,3)
  writeFileSync(new URL('spot.png',import.meta.url),point)
  const edge={x:window.width-1,y:window.height-1}
  const {meta:corner}=await run(edge)
  assert.deepEqual(corner.region,{x:edge.x-100,y:edge.y-100,width:101,height:101})
  const pixel={...edge,width:1,height:1}
  assert.deepEqual((await run(pixel)).meta.region,pixel)
  const seam={x:Math.floor(window.width*.65),y:65,width:175,height:99}
  assert.deepEqual((await run(seam)).meta.region,seam)
  await run({x:window.width,y:10},true)
  await run({x:window.width-1,y:0,width:2,height:1},true)
  await run({x:12.5,y:4},true)
  await run({width:8,height:10},true)
  const {meta,bytes:copy}=await run({copy:true})
  assert(meta.copied)
  writeFileSync(new URL('copy.png',import.meta.url),copy)
  const partial=await run({save:true,copy:true})
  assert.equal(partial.meta.copied,false)
  assert(partial.meta.warnings.length && partial.meta.path)
  assert((await run({record:'start'})).recording)
  await run({record:'start'},true)
  await delay(1650)
  const video=await run({record:'stop'})
  const film=readFileSync(video.path)
  assert.equal(film.readUInt32BE(0),0x1a45dfa3)
  writeFileSync(new URL('video.webm',import.meta.url),film)
  await run({record:'stop'},true)
  const region={x:380,y:280,width:320,height:180}
  const small=await run({record:'start',...region})
  assert.deepEqual(small.region,region)
  await delay(950)
  const end=await run({record:'stop'})
  writeFileSync(new URL('region.webm',import.meta.url),readFileSync(end.path))
  await run({record:'start',...region})
  writeFileSync(new URL('window-move',import.meta.url),'ready')
  const moved=new URL('window-moved',import.meta.url)
  for(let n=0;n<180&&!existsSync(moved);n++)await delay(60)
  assert(existsSync(moved),'没有切换对话')
  await run({},true)
  await run({record:'stop'},true)
  writeFileSync(new URL('window-ok',import.meta.url),JSON.stringify({window,region:part.region,spot:spot.point,film:film.length}))
  return '窗口、区域、点位、复制、录像已核对。'
}
