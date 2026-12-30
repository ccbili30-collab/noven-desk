/**
 * [设计意图] 会话设置只属于当前会话。编辑器与管家必须读懂同一份文字。
 * 旧文件只供编辑页接续，确认修改时才创建新文件。无法解释的文件不可当空白保存。
 */
export const SESSION_SETTINGS_EMPTY = {
  answerIdentity: '', myIdentity: '', prompt: '', background: '', perTurn: '', style: '',
} as const

/** Persona, instructions and style fields specific to one conversation. */
export type SessionSettings = Readonly<Record<keyof typeof SESSION_SETTINGS_EMPTY, string>>

/**
 * Select the current or historical settings location for this conversation.
 * @param session Identifier of the conversation that owns this request.
 * @param legacy Request the earlier simulator settings file.
 * @returns The workspace-relative file for one session, never an arbitrary project path.
 */
export function sessionSettingsPath(session: string, legacy = false): string {
  if (!session || /[/\\:\0]/u.test(session)) throw Object.assign(new Error('Invalid session'), { code: 'EINVAL' })
  return '.noven/' + (legacy ? 'sim/' : 'session/') + session + '.json'
}

/**
 * Decode user settings while retaining additional fields for later edits.
 * @param content Original settings text.
 * @returns Known fields plus any additional original keys, or undefined for damaged data.
 */
export function parseSessionSettings(content: string): SessionSettings | undefined {
  let data: unknown
  try { data = JSON.parse(content.replace(/^\uFEFF/u, '')) } catch { return }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return
  const values = { ...SESSION_SETTINGS_EMPTY, ...data }
  for (const key of Object.keys(SESSION_SETTINGS_EMPTY) as (keyof SessionSettings)[]) {
    if (typeof values[key] !== 'string') return
  }
  return values
}
