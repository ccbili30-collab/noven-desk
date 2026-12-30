/** A local DSH profile can register unrelated tools. Limit this agent's view and dispatch. */
export const inject = ['tools']

export function apply(ctx) {
  const prefix = 'mcp__noven-workspace__'
  ctx.on('agent/created', ({ agent }) => {
    const allow = ctx.tools.schemas().map(tool => tool.name).filter(name => name.startsWith(prefix))
    if (!allow.includes(prefix + 'noven_document')) throw new Error('无法连接诺文作品工具。')
    agent.ctx.tools.restrict({ allow })
    agent.ctx.tools.guard(({ name }) => allow.includes(name) ? undefined : '本次委托只能使用诺文作品工具。')
  })
}
