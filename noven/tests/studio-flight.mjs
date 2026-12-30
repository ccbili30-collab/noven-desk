import assert from 'node:assert/strict'

export async function checkFlight({page,s,post}) {
  const send = {x:998, y:817, left:411, top:790, dock:false}
  const edge = {x:1254, y:776, left:1234, top:757, dock:false}
  const bounds = (home,width,height)=>post({kind:'bounds',rect:{x:home.left,y:home.top,width,height},home})
  const view = (turn, message)=>post({kind:'view',canvasExposed:true,visible:false,compact:true,boardTurn:turn,message})
  const steps = () => page.evaluate(()=>window.flights)
  const wait = async way => page.waitForFunction(way=>window.flights.some(f=>f.way===way),way,{timeout:1300})
  await page.evaluate(()=>{
    window.flights=[]
    window.room.addEventListener('message',({data})=>{if(data.kind==='flight')window.flights.push(data)})
  })
  await view(null)
  await bounds(send,636,54)
  await post({kind:'submitted',message:'launch',origin:send})
  await post({kind:'withdrawn',message:'launch'})
  await page.waitForTimeout(80)
  assert.equal((await steps()).length,0,'未接收的输入不能出发')
  await post({kind:'submitted',message:'one',origin:send})
  const work = (turn, message, working)=>post({kind:'activity',work:{
    turn,message,working,waiting:false,canStop:working,step:null,edits:[],end:null,reply:working?'':'明白了。'
  }})
  await post({kind:'admitted',message:'one'})
  await bounds(edge,206,38)
  await wait('out')
  await view('one-turn','one')
  await work('previous-turn','previous',false)
  await page.waitForTimeout(42)
  await work('one-turn','one',true)
  await page.waitForTimeout(140)
  assert.equal((await steps()).filter(f=>f.way==='out').length,1, '服务回执不能让她第二次起飞')
  assert.equal((await steps()).some(f=>f.way==='clear'),false,'上一轮的回报不能收走本轮的动作')
  assert.equal((await steps())[0].home.x,998)
  assert.equal((await steps())[0].home.y,817)
  await wait('clear')
  const landing=s.locator('[data-parked] .nv-assistant-cursor')
  await landing.waitFor({timeout:750})
  const besideEdge=spot=>spot && spot.x>send.x && spot.x<edge.x && spot.y<edge.top &&
    Math.hypot(spot.x-edge.x,spot.y-edge.y)<100
  assert.ok(besideEdge(await landing.boundingBox()),'收边后飞到新位置，旧消息没有收走指针')
  await view(null)
  await work('one-turn','one',false)
  await wait('in')
  const origin=(await steps()).find(f=>f.way==='in').home
  assert.equal(origin.x,edge.x)
  assert.equal(origin.y,edge.y)
  const note=s.locator('.nv-work-whisper')
  await note.waitFor({timeout:1250})
  assert.match(await note.textContent(), /明白了/)
  await page.waitForTimeout(460)
  await page.evaluate(()=>window.flights=[])
  await bounds(send,636,54)
  await post({kind:'submitted',message:'fast',origin:send})
  await bounds(edge,206,38)
  await post({kind:'admitted',message:'fast'})
  await work('fast','fast',false)
  await wait('out')
  const fast=(await steps()).find(f=>f.way==='out')
  assert.equal(fast.home.x,send.x)
  assert.ok(besideEdge(fast.tip),'先收边、后收到确认，也要飞往最新位置')
  await wait('in')
  await page.waitForTimeout(470)
  await bounds(send,636,54)
  await page.evaluate(()=>window.flights=[])
  // The second question can be accepted before the first has a turn, or while that
  // turn runs. Stopping the current work does not discard the waiting question.
  for (const paused of [true,false]) {
    const first=paused?'busy':'early'
    const second=first+'-next'
    const queued={...send,x:send.x-78}
    await post({kind:'submitted',message:first,origin:send})
    await post({kind:'admitted',message:first})
    await wait('out')
    const busy=async()=>{
      await view(first,first)
      await work(first,first,true)
    }
    if (paused) await busy()
    await post({kind:'submitted',message:second,origin:queued})
    await post({kind:'admitted',message:second})
    if (!paused) await busy()
    if (paused) {
      await post({kind:'view',canvasExposed:true,visible:false,compact:true,boardTurn:null,stopped:first})
      await post({kind:'activity',work:null})
    } else {
      await view(null)
      await work(first,first,false)
      await wait('in')
    }
    assert.deepEqual((await steps()).filter(f=>f.way==='out').map(f=>f.home.x),[send.x])
    await view(second,second)
    await work(second,second,true)
    await page.waitForTimeout(98)
    assert.deepEqual((await steps()).filter(f=>f.way==='out').map(f=>f.home.x),[send.x,queued.x],
      paused?'停止后继续，保留排队发言原本的起点':'首句尚未起跑，第二句也需要保留出发点')
    await view(null)
    await work(second,second,false)
    await page.waitForTimeout(910)
    await page.evaluate(()=>window.flights=[])
  }
  await post({kind:'submitted',message:'lost',origin:send})
  await post({kind:'admitted',message:'lost'})
  await wait('out')
  await post({kind:'view',canvasExposed:false,visible:true})
  await view(null)
  await view('lost-turn','lost')
  await work('lost-turn','lost',true)
  await page.waitForTimeout(85)
  assert.equal((await steps()).filter(f=>f.way==='out').length,1,'离开画布不能重播起飞')
  await view(null)
  await work('lost-turn','lost',false)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.evaluate(()=>window.flights=[])
  await post({kind:'submitted',message:'still',origin:send})
  await post({kind:'admitted',message:'still'})
  await view('still-turn','still')
  await work('still-turn','still',true)
  await page.waitForTimeout(100)
  assert.equal((await steps()).filter(f=>f.way==='out').length,0)
  await page.evaluate(()=>{
    window.followed=[]
    window.room.addEventListener('message',({data})=>{
      if(data.kind==='follow' && data.automatic)window.followed.push(data.turn)
    })
  })
  const showStep=turn=>post({kind:'activity',work:{
    turn,message:turn,working:true,waiting:false,canStop:true,step:null,edits:[],end:null,reply:'',watchCount:1
  }})
  const gap=async turn=>{
    await post({kind:'submitted',message:turn,origin:send})
    await view(turn,turn)
    await post({kind:'activity',work:null})
  }
  await gap('fast')
  await showStep('fast')
  await page.waitForFunction(()=>window.followed.length===1,null,{timeout:1600})
  await showStep('fast')
  await gap('withdrawn')
  await post({kind:'withdrawn',message:'withdrawn'})
  await showStep('withdrawn')
  await gap('left')
  await post({kind:'view',canvasExposed:false,visible:true})
  await view('left','left')
  await showStep('left')
  await gap('before')
  await view('instead','instead')
  await showStep('instead')
  await view('before','before')
  await showStep('before')
  await page.waitForTimeout(120)
  assert.deepEqual(await page.evaluate(()=>window.followed),['fast'],
    '发送后暂时没有动作，也只能跟随本次发言一次。撤回、离开和换轮都要作废。')
  console.log('已确认的发言从发送键出发，输入条收边没有换掉起点')
}
