/** Script only the model messages. The installed command-line client executes the tools.
 * No account, external endpoint, private project or shared model configuration is used. */
import { createServer } from 'node:http'
import { once } from 'node:events'
import { reviewSteps } from './local-review.mjs'
import { crewModel } from './local-crew.mjs'
import { setTimeout as pause } from 'node:timers/promises'

const patch =
  '*** Begin Patch\n*** Update File: 正文/上卷/末班船.md\n@@\n-桥头挂着一盏雪白的电灯。\n+桥头挂着一盏橘红色的煤油灯。\n*** End Patch'
const commands = [
  "grep -n '桥头' 设定/渡口/README.md 正文/上卷/末班船.md",
  "sed -n '5p' 设定/渡口/README.md",
  "apply_patch <<'PATCH'\n" + patch + '\nPATCH',
  "grep -n '橘红色的煤油灯' 正文/上卷/末班船.md"
]
export const question = '把《末班船》里桥头的灯改成和渡口设定一致，再查一遍。'
export const answer = '改后又查了一遍，正文第 9 行和设定一致。'
const take = [
  { x: 230, y: 12, width: 699, height: 338 },
  { x: 305, y: 89 }
]
export const lookQuestions = [
  '请截取画布左上角，看看那一块有多大。',
  '再取一下窗口里（305，89）这个点的颜色。'
]

// Only the installed client can resolve the deferred tool and return an image to this test.
function screenReply(turn, call, item, receipts) {
  const id = 'local_shot_' + turn
  const available = [
    ...call.tools,
    ...call.input
      .filter((row) => row.type === 'tool_search_output')
      .flatMap((row) => row.tools ?? [])
  ]
  const tool = available.find(
    (group) => group.name === 'mcp__noven' && group.tools?.some((t) => t.name === 'noven_window')
  )
  const returned = call.input.find(
    (row) => row.type === 'function_call_output' && row.call_id === id
  )
  if (!tool && !returned && !call.input.some((row) => row.call_id === 'lookup_' + turn)) {
    console.log('在本机会话查找窗口工具')
    return {
      ...item,
      type: 'tool_search_call',
      execution: 'client',
      arguments: { query: 'noven_window' },
      call_id: 'lookup_' + turn
    }
  }
  if (tool && !returned) {
    console.log('通过编程助手取图', take[turn])
    return {
      ...item,
      type: 'function_call',
      call_id: id,
      namespace: tool.name,
      name: 'noven_window',
      arguments: JSON.stringify(take[turn])
    }
  }
  const output = Array.isArray(returned?.output) ? returned.output : []
  const data = output.find((t) => t.type === 'input_text' && t.text.includes('"window"'))?.text
  const image = output.find((t) => t.type === 'input_image')?.image_url
  const meta = data ? JSON.parse(data) : null
  const { point, region } = meta || {}
  const color =
    point?.rgb &&
    '#' +
      point.rgb
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
  const text =
    region && image
      ? color
        ? `这个点的颜色是 ${color}。`
        : `截到了，宽 ${region.width}、高 ${region.height} 像素。`
      : '未取得图像。'
  console.log('本地服务实际收到', region, color, image?.length || 0)
  receipts.set(turn, { region, image, color, point, text })
  return {
    ...item,
    type: 'message',
    role: 'assistant',
    phase: 'final_answer',
    content: [{ type: 'output_text', text }]
  }
}

export async function serveModel(preview, receive) {
  const crew = process.argv.includes('--local-crew') ? crewModel() : undefined
  const windowTest = process.argv.includes('--local-window')
  const receipts = new Map()
  let screenTurn = 0
  let requestNumber = 0
  let review = false
  const seen = new Map()
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/responses') {
      res.writeHead(404).end()
      return
    }
    const chunks = []
    for await (const data of req) chunks.push(data)
    const call = JSON.parse(Buffer.concat(chunks).toString())
    const outputs = call.input.filter(
      (x) => x.type === 'function_call_output' || x.type === 'custom_tool_call_output'
    )
    for (const row of outputs)
      if (/^call_nv[1-4]$/.test(row.call_id) && !seen.has(row.call_id)) {
        const result = String(row.output)
        seen.set(row.call_id, result)
        console.log('已返回本地工具结果', row.call_id, result.length, '字')
      }
    const tools = call.tools?.map((t) => t.name) || []
    if (tools.includes('exec_command')) receive?.(call)
    const n = seen.size
    const cmd = commands[n]
    const run = tools.includes('exec_command')
    if (run && n === 0 && !windowTest && !crew && !preview)
      console.log(
        '本地已给出的调用',
        tools.filter((s) => /(?:noven|exec_command|apply_patch|search_tool|tool_search)/i.test(s))
      )
    const seqId = ++requestNumber
    const response = { id: 'resp_noven_' + seqId, status: 'in_progress' }
    let seq = 0
    const send = (type, event) =>
      res.write(
        'event: ' +
          type +
          '\ndata: ' +
          JSON.stringify({ type, sequence_number: ++seq, ...event }) +
          '\n\n'
      )
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    send('response.created', { response })
    const item = { id: 'nv_' + seqId, status: 'completed' }
    if (run && process.argv.includes('--local-image')) {
      const received = outputs.find((row) => row.call_id === 'call_nv1')
      const image = Array.isArray(received?.output) && received.output.some(
        (part) => part.type === 'input_image' && part.image_url.startsWith('data:image/')
      )
      console.log('查看本地图片', tools.includes('view_image'), '收到图片', image)
      if (n) await new Promise((ready) => setTimeout(ready, 2600))
      Object.assign(item, n || !tools.includes('view_image') ? {
        type: 'message', role: 'assistant', phase:'final_answer',
        content:[{type:'output_text',text:image ? '助手收到了海风图。':'图片未返回。'}]
      } : {
        type:'function_call', call_id:'call_nv1', name:'view_image',
        arguments: JSON.stringify({path:'海风.png'})
      })
      publish(item, 0)
      end([item])
      return
    }
    if (run && process.argv.includes('--local-pages')) {
      Object.assign(item, n ? {
        type: 'message', role: 'assistant', phase:'final_answer',
        content:[{type:'output_text',text:(seen.get('call_nv1')?.match(/已点亮 6/g)?.length === 2) ? '两页各点亮了六次。':'没有收到两页的点亮结果。'}]
      } : {
        type:'function_call', call_id:'call_nv1', name:'exec_command',
        arguments: JSON.stringify({
          cmd: 'node 试用.mjs --twelve',
          yield_time_ms: 15000,
          sandbox_permissions: 'require_escalated',
          justification: '允许在临时目录启动本机网页试用，检查两页点亮结果吗？'
        })
      })
      publish(item,0)
      end([item])
      return
    }
    if (run && preview) {
      const {summary,...answer}=await preview.next(call)
      const steps=[]
      if(summary){
        const comment={id:item.id+'_note',type:'message',role:'assistant',status:'completed',phase:'commentary',content:[{type:'output_text',text:summary}]}
        publish(comment,0)
        steps.push(comment)
        await pause(1250)
      }
      Object.assign(item,answer)
      await pause(answer.name==='apply_patch'?2400:550)
      publish(item,steps.length)
      end([...steps,item])
      return
    }
    if (run && review) {
      const steps = reviewSteps(call, receipts)
      const events = []
      for (const [ms, step] of steps) {
        await pause(ms)
        events.push({ ...step, id: item.id + '_' + events.length, status: 'completed' })
        publish(events.at(-1), events.length - 1)
      }
      end(events)
      return
    }
    if (run && crew) {
      const [reply, wait] = crew.reply(call)
      Object.assign(item, reply)
      await pause(wait)
    } else if (run && windowTest) {
      Object.assign(item, screenReply(screenTurn, call, item, receipts))
    } else if (run && cmd) {
      console.log('下发本地操作', n + 1, cmd.split(' ')[0])
      if (n === 2 && tools.includes('apply_patch'))
        Object.assign(item, {
          type: 'custom_tool_call',
          call_id: 'call_nv3',
          name: 'apply_patch',
          input: patch
        })
      else
        Object.assign(item, {
          type: 'function_call',
          call_id: 'call_nv' + (n + 1),
          name: 'exec_command',
          arguments: JSON.stringify({ cmd })
        })
    } else {
      const text =
        run && seen.get('call_nv4')?.includes('9:桥头挂着一盏橘红色的煤油灯。')
          ? answer
          : '渡口灯光校对'
      Object.assign(item, {
        type: 'message',
        role: 'assistant',
        phase: 'final_answer',
        content: [{ type: 'output_text', text }]
      })
    }
    if (run && !crew)
      await pause(
        windowTest ? (item.type === 'message' ? 3950 : 1000) : [1800, 3200, 4200, 6100, 3700][n]
      )
    if(item.type==='message' && item.content[0].text===answer && !windowTest && !crew) {
      const ref={output_index:0,item_id:item.id,content_index:0}
      send('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',content:[]}})
      send('response.content_part.added',{...ref,part:{type:'output_text',text:'',annotations:[]}})
      for(const delta of [answer.slice(0,5),answer.slice(5,12),answer.slice(12)]) {
        send('response.output_text.delta',{...ref,delta})
        await pause(520)
      }
      send('response.output_text.done',{...ref,text:answer})
      send('response.content_part.done',{...ref,part:item.content[0]})
      send('response.output_item.done',{output_index:0,item})
    } else publish(item, 0)
    end([item])
    function publish(entry, index) {
      send('response.output_item.added', {
        output_index: index,
        item: { ...entry, status: 'in_progress' }
      })
      send('response.output_item.done', { output_index: index, item: entry })
    }
    function end(output) {
      send('response.completed', {
        response: {
          ...response,
          status: 'completed',
          output,
          usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
        }
      })
      res.end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    address: 'http://127.0.0.1:' + server.address().port + '/v1',
    seen,
    receipts,
    crew,
    revisit() {
      review = true
    },
    nextScreen() {
      screenTurn++
    },
    stop() {
      server.closeAllConnections()
      server.close()
    }
  }
}
