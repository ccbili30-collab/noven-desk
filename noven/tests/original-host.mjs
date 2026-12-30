/** Isolated command transport for exercising the packaged conversation contract.
 * A test must explicitly preload this module into the temporary studio process.
 * Never pass a request on to a live agent, including from error branches. */
import child from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'
import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'

const execute = child.execFile
function command(file, args, options, callback) {
  if (!file.endsWith('/bin/orca')) return execute(file, args, options, callback)
  const root = process.env.NOVEN_DATA_ROOT
  const data = JSON.parse(readFileSync(join(root, 'host.json'), 'utf8'))
  const [, verb, address] = args
  appendFileSync(join(root, 'calls'), JSON.stringify(args) + '\n')
  const answer = (result, code = 0) => {
    const stdout = JSON.stringify({ ok: !!result, result })
    setTimeout(
      () => callback(code ? Object.assign(Error('exit'), { code, stdout }) : null, stdout, ''),
      data.delay?.[verb] || 0,
    )
  }
  if (data.offline || data.reject?.includes(verb)) return answer(null, 1)
  if (verb === 'list') return answer({ agents: data.chats })
  const chat = data.chats.find((c) => 'orca_session_id:' + c.orcaSessionId === address)
  if (verb === 'show') {
    const next = data.switchAfterRead && readFileSync(join(root,'calls'),'utf8').includes('"agent","read"')
      ? { ...chat, ...data.switchAfterRead } : chat
    return answer({ places: next ? [next] : [] })
  }
  if (verb === 'read' && chat) return answer({ ...chat, limited: data.limited, entries: data.entries ?? [], ...data.readFields })
  if (verb === 'send' && chat) {
    if (data.rejectBeforeAdmission) return answer({ status:'refused', code:'not_admitted', message:'not queued' }, 1)
    const requestId = globalThis.crypto.randomUUID()
    return answer({
      status: 'accepted',
      receipt: { requestId, orcaSessionId: chat.orcaSessionId, delivery: data.delivery },
    })
  }
  if (verb === 'wait') {
    const verdict = data.verdicts?.[address] ?? data.verdict
    return answer(
      { requestId: address, orcaSessionId: data.chats[0].orcaSessionId, ...verdict },
      verdict.status === 'timed_out' ? 2 : 0,
    )
  }
  answer(null, 1)
}
command[promisify.custom] = (file, args, options) =>
  new Promise((resolve, reject) =>
    command(file, args, options, (error, stdout, stderr) => (error ? reject(error) : resolve({ stdout, stderr }))),
  )
child.execFile = command
syncBuiltinESMExports()
