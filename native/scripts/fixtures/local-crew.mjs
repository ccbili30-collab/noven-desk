/** This loopback test replies to a parent and to two real child threads independently. */
const questions = [
  '只读《潮汐》这一份文件，请告诉我什么时候涨潮。',
  '只读《航线》这一份文件，请告诉我绕哪边。'
]
const jobs = [
  ['潮汐.md', '傍晚涨潮。'],
  ['航线.md', '向东绕过灯塔。']
]
export const crewQuestion = '请两位助手分头查一下潮汐和航线，各自读完后告诉我结果。'
export const crewSummary = '两位都已查完。傍晚涨潮，向东绕过灯塔。'
const message = (text) => ({
  type: 'message',
  role: 'assistant',
  phase: 'final_answer',
  content: [{ type: 'output_text', text }]
})
const invoke = (call_id, name, args, namespace) => ({
  type: 'function_call',
  name,
  namespace,
  call_id,
  arguments: JSON.stringify(args)
})
export function crewModel() {
  const workers = [],
    results = new Map(),
    done = []
  function reply(call) {
    const output = (id) =>
      call.input.find((x) => x.type === 'function_call_output' && x.call_id === id)?.output
    const user = call.input
      .filter((x) => x.role === 'user')
      .map((x) => JSON.stringify(x.content))
      .join('\n')
    const seat = questions.findIndex((q) => user.includes(q))
    if (seat >= 0) {
      const [file, text] = jobs[seat]
      const read = output('read_' + seat)
      if (read == null) {
        console.log('助手读取', file)
        return [
          invoke('read_' + seat, 'exec_command', { cmd: 'cat ' + file }),
          seat === 0 ? 3700 : 2800
        ]
      }
      if (!String(read).includes(text)) {
        console.warn('未读到原句', file, String(read).slice(0, 170))
        return [message('没有查到。'), 80]
      }
      results.set(seat, text)
      console.log('助手读到了', seat, text)
      return [message(text), seat === 0 ? 4800 : 8800]
    }
    for (const i of [0, 1]) {
      const data = output('start_' + i)
      if (data && !workers[i]) {
        console.log('分工回执', i, String(data).slice(0, 240))
        let parsed
        try {
          parsed = JSON.parse(data)
        } catch {
          return [message('没有收到分工回执。'), 80]
        }
        if (!parsed?.agent_id) return [message('没有收到助手身份。'), 80]
        workers[i] = parsed
      }
      const gotten = output('wait_' + i)
      if (gotten && !done.includes(i)) {
        const reply = JSON.parse(gotten)
        if (reply.timed_out || reply.status?.[workers[i]?.agent_id]?.completed !== jobs[i][1])
          return [message('未获得助手回复。'), 80]
        console.log('完成回执', i, workers[i].nickname, jobs[i][1])
        done.push(i)
      }
    }
    const tools = [
      ...call.tools,
      ...call.input.filter((x) => x.type === 'tool_search_output').flatMap((x) => x.tools ?? [])
    ]
    const space = tools.find((t) => t.tools?.some((f) => f.name === 'spawn_agent'))?.name
    if (!space) {
      if (call.input.some((x) => x.call_id === 'find_helpers'))
        return [message('没有找到分工能力。'), 80]
      console.log('查找分工工具')
      return [
        {
          type: 'tool_search_call',
          execution: 'client',
          arguments: { query: 'wait_agent spawn_agent' },
          call_id: 'find_helpers'
        },
        750
      ]
    }
    if (workers.length < 2) {
      const i = workers.length
      return [
        invoke('start_' + i, 'spawn_agent', { message: questions[i], fork_context: false }, space),
        900
      ]
    }
    if (done.length < 2) {
      const i = done.length
      return [
        invoke(
          'wait_' + i,
          'wait_agent',
          { targets: [workers[i].agent_id], timeout_ms: 30000 },
          space
        ),
        950
      ]
    }
    return [message(results.size === 2 ? crewSummary : '缺少原文。'), 2400]
  }
  return { workers, results, done, reply }
}
