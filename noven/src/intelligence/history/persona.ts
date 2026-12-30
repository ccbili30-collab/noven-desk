import { checkedDirectory, readProjectText } from 'noven-ledger'
import { parseSessionSettings, sessionSettingsPath, type SessionSettings } from 'noven-ledger/session-profile'
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'

type StoredSessionSettings = Partial<SessionSettings>

async function readSessionSettings(cwd: string, sessionId: string): Promise<StoredSessionSettings> {
  try {
    const parts = sessionSettingsPath(sessionId).split('/')
    const file = parts.pop()!
    const raw = await readProjectText(join(await checkedDirectory(await realpath(cwd), parts), file))
    return raw ? parseSessionSettings(raw) ?? {} : {}
  } catch {
    return {}
  }
}

function buildStaticSection(s: StoredSessionSettings): string {
  const parts: string[] = []
  if (typeof s.answerIdentity === 'string' && s.answerIdentity.trim() !== '') {
    parts.push(`【你的代入身份】\n${s.answerIdentity.trim()}`)
  }
  if (typeof s.myIdentity === 'string' && s.myIdentity.trim() !== '') {
    parts.push(`【对方的身份】\n${s.myIdentity.trim()}`)
  }
  if (typeof s.prompt === 'string' && s.prompt.trim() !== '') {
    parts.push(`【对话设定与提示词】\n${s.prompt.trim()}`)
  }
  if (typeof s.background === 'string' && s.background.trim() !== '') {
    parts.push(`【背景资料】\n${s.background.trim()}`)
  }
  return parts.join('\n\n')
}

function buildTailContext(s: StoredSessionSettings): string {
  const parts: string[] = []
  if (typeof s.style === 'string' && s.style.trim() !== '') {
    parts.push(`文风与表达偏好：${s.style.trim()}`)
  }
  if (typeof s.perTurn === 'string' && s.perTurn.trim() !== '') {
    parts.push(`本轮附言：${s.perTurn.trim()}`)
  }
  return parts.join('\n')
}


/** The project owns the author's existing session-specific settings, independently of the selected executor. */
export async function persona(cwd: string, sessionId: string) {
  const fields = await readSessionSettings(cwd, sessionId)
  return [buildStaticSection(fields), buildTailContext(fields)].filter(Boolean).join('\n')
}
