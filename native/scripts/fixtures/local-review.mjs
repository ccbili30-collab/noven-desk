/** Second question in the same installed session. The client alone supplies file and revision output.
 * The offline web provider returns actions only, just like a record with no page text. */
export const revisit = '复盘一下刚才的改动。查一下渡口的版本记录和夜航资料，再对照现在的正文。'
export const answerAgain =
  '版本记录写的是“渡口改用煤油灯”。正文第 9 行已经一致。网页记录只有地址，未取得正文。'
export const revision = '渡口改用煤油灯'
export const sourceQuery = '末班船 渡口 夜航'
export const site = 'https://tides.example/harbour'
const run = (id, cmd) => ({
  type: 'function_call',
  name: 'exec_command',
  arguments: JSON.stringify({ cmd }),
  call_id: id
})
const web = (action) => ({ type: 'web_search_call', action })
export function reviewSteps(call, receipts) {
  for (const row of call.input) {
    if (row.type === 'function_call_output' && ['review_log', 'review_now'].includes(row.call_id))
      receipts.set(row.call_id, String(row.output))
  }
  if (!receipts.has('review_log'))
    return [[1100, run('review_log', 'git log --oneline -1 -- 设定/渡口/README.md')]]
  if (!receipts.has('review_now'))
    return [
      [3400, web({ type: 'search', query: sourceQuery })],
      [3100, web({ type: 'open_page', url: site })],
      [3100, run('review_now', "grep -n '桥头' 正文/上卷/末班船.md")]
    ]
  const verified =
    receipts.get('review_log').includes(revision) &&
    receipts.get('review_now').includes('9:桥头挂着一盏橘红色的煤油灯。')
  return [
    [
      3600,
      {
        type: 'message',
        role: 'assistant',
        phase: 'final_answer',
        content: [{ type: 'output_text', text: verified ? answerAgain : '没有查到。' }]
      }
    ]
  ]
}
