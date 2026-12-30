/** The offline model sends instructions only. The installed client owns discovery,
 * file reads, edits, MCP transport and the image bytes we compare on return. */
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export function previewModel() {
  const commands = []
  let order = 0,
    pending,
    ready,
    sent = false,
    aborted = false
  const reply = async (input, fail = false, summary) => {
    const ticket = Promise.withResolvers()
    commands.push({ input, fail, summary, id: 'window_task_' + ++order, n: order, ticket })
    ready?.()
    const timer = setTimeout(() => ticket.reject(Error('操作超时 ' + order)), 102000)
    try {
      return await ticket.promise
    } finally {
      clearTimeout(timer)
    }
  }
  async function next(call) {
    if (pending) {
      const latest = call.input.findLast(
        (row) => row.call_id === pending.id && /call_output$/.test(row.type)
      )
      const current = pending
      pending = undefined
      try {
        assert(latest, '没有收到操作结果 ' + current.id)
        if (current.input.change || current.input.read) {
          console.log('收到编程结果', current.id, String(latest.output).length)
          current.ticket.resolve(String(latest.output))
        } else {
          const output = Array.isArray(latest.output) ? latest.output : []
          const data = (
            output
              .filter((t) => t.type === 'input_text')
              .map((t) => t.text)
              .join('\n') || (typeof latest.output === 'string' ? latest.output : '')
          )
            .replace(/^Wall time:[^\n]*\nOutput:\s*/, '')
            .trim()
          const image = output.find((t) => t.type === 'input_image')?.image_url
          console.log(
            '收到运行画面',
            current.id,
            current.input.action,
            (data || '').slice(0, 120),
            image?.length || 0
          )
          if (current.fail) {
            assert(data && !image)
            current.ticket.resolve(data)
          } else {
            assert(data)
            const meta = JSON.parse(data)
            if (!['list', 'close'].includes(current.input.action)) {
              assert(image?.startsWith('data:image/jpeg;base64,'), '没有取得原图')
              if (process.env.NOVEN_CAPTURE_DIR) {
                const base = process.env.NOVEN_CAPTURE_DIR
                writeFileSync(
                  join(base, '实收-' + current.n + '.jpg'),
                  Buffer.from(image.split(',')[1], 'base64')
                )
                // Keep the original image untouched. Let the local viewer align the next input
                // with the preceding receipt without persisting typed text or shell arguments.
                const { action, x, y, toX, toY } = current.input
                const { id, width, height, targets } = meta
                writeFileSync(
                  join(base, '位置-' + current.n + '.json'),
                  JSON.stringify({ id, width, height, targets, action, x, y, toX, toY }) + '\n'
                )
              }
            }
            current.ticket.resolve({ ...meta, image: image?.split(',')[1] })
          }
        }
      } catch (e) {
        current.ticket.reject(e)
      }
    }
    if (!commands.length && !aborted) {
      const gate = Promise.withResolvers()
      ready = gate.resolve
      await Promise.race([gate.promise, delay(75000, undefined, { ref: false })])
      ready = undefined
    }
    const step = commands[0]
    const message = (text) => ({
      type: 'message',
      role: 'assistant',
      phase: 'final_answer',
      content: [{ type: 'output_text', text }]
    })
    if (!step || aborted) return message('结束本机试用。')
    const { input, id, summary } = step
    const available = [
      ...call.tools,
      ...call.input.filter((t) => t.type === 'tool_search_output').flatMap((t) => t.tools ?? [])
    ]
    const tool = available.find(
      (group) => group.name === 'mcp__noven' && group.tools?.some((t) => t.name === 'noven_preview')
    )
    if (!input.done && !tool && !sent) {
      sent = true
      return {
        type: 'tool_search_call',
        execution: 'client',
        arguments: { query: 'noven_preview' },
        call_id: 'find_preview'
      }
    }
    commands.shift()
    if (input.done) {
      step.ticket.resolve()
      return message(input.done)
    }
    pending = step
    if (input.change)
      return {
        summary,
        type: 'custom_tool_call',
        name: 'apply_patch',
        input: input.change,
        call_id: id
      }
    if (input.read)
      return {
        summary,
        type: 'function_call',
        name: 'exec_command',
        arguments: JSON.stringify({ cmd: input.read }),
        call_id: id
      }
    if (!tool) {
      step.ticket.reject(Error('未找到画布运行工具'))
      return message('没有收到运行工具。')
    }
    return {
      summary,
      type: 'function_call',
      namespace: tool.name,
      name: 'noven_preview',
      arguments: JSON.stringify(input),
      call_id: id
    }
  }
  return {
    reply,
    next,
    close: () => {
      aborted = true
      ready?.()
      for (const step of [...commands, pending]) step?.ticket.reject(Error('试用已经退出'))
    }
  }
}
