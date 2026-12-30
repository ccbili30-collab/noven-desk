import { readFile } from 'node:fs/promises'

// This process runs outside the host package tree. The live grant supplies the
// very same action schemas that the built-in tools use for this build.
export async function workspaceTools() {
  const path = process.env.NOVEN_BRIDGE_CRED_FILE
  if (!path) return []
  const grant = JSON.parse(await readFile(path, 'utf8'))
  if (!Array.isArray(grant.tools)) throw new Error('No desktop tool descriptions')
  return grant.tools
}

/** Desktop card and canvas tools never fall back to direct project writes. */
export async function callNovenHost(endpoint, input) {
  const path = process.env.NOVEN_BRIDGE_CRED_FILE
  if (!path) return { ok: false, error: 'This tool requires a live Noven desktop workspace grant' }
  try {
    const grant = JSON.parse(await readFile(path, 'utf8'))
    if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/u.test(grant.hostUrl) || !/^[a-f0-9]{64}$/u.test(grant.token)) {
      throw new Error('Invalid grant')
    }
    const seconds = endpoint === 'team' ? grant.teamTimeoutSeconds : grant.timeoutSeconds
    const response = await fetch(`${grant.hostUrl}/api/noven-spatial-internal/${endpoint}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout((seconds ?? 15) * 1000),
      headers: { 'content-type': 'application/json', 'x-noven-bridge-token': grant.token },
      body: JSON.stringify(input),
    })
    const result = await response.json()
    return response.ok ? result : { ok: false, error: result.error || `Noven host refused the request (${response.status})` }
  } catch {
    return { ok: false, error: 'The Noven desktop workspace grant is invalid, expired, or unavailable' }
  }
}
