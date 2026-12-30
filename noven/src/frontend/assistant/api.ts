import type { AssistantChoice } from 'noven-protocol'

export async function request<Result>(
  op: string,
  fields: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<Result> {
  const reply = await fetch('api/assistants', {
    method: 'POST',
    ...(signal && { signal }),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, ...fields }),
  })
  const data = await reply.json()
  if (!reply.ok) throw new Error(data.error)
  return data as Result
}

export interface Choices {
  readonly providers: AssistantChoice[]
}
export const ready = (p: AssistantChoice) => p.installed && !p.disabled && p.usable
