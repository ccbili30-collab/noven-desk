/**
 * [设计意图] 进入项目写操作前先确认收到的是完整对象。乱码和错误类型不能被转换成
 * 作者没有选择的名字、目标或动作。各服务再用自己的规则验证对象里的字段。
 * @param request A buffered request from a registered host route.
 * @param maxBytes Optional byte budget for this operation, before decoding.
 * @returns The supplied fields, or a rejection to return without dispatching a mutation.
 */
export async function requestFields(request: Request, maxBytes = Infinity): Promise<Record<string, unknown> | Response> {
  const headers = { 'Cache-Control': 'private, no-store' }
  const bytes = await request.arrayBuffer()
  if (bytes.byteLength > maxBytes) return Response.json({ error: 'size' }, { status: 413, headers })
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const fields: unknown = JSON.parse(text)
    if (fields && typeof fields === 'object' && !Array.isArray(fields)) return fields as Record<string, unknown>
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error
  }
  return Response.json({ error: 'format' }, { status: 400, headers })
}
