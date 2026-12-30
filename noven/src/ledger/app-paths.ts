/* Host-independent configuration. File identities and project registration share one private home. */
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const DEFAULT_PROJECT_NAME = 'project'

/**
 * Resolve the application-private root.
 * @param env - process environment; `NOVEN_HOME` overrides the default.
 * @returns absolute ledger root.
 */
export function resolveAppHome(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.NOVEN_HOME?.trim()
  return configured === undefined || configured === '' ? join(homedir(), '.noven') : resolve(configured)
}

/**
 * Resolve the root that holds app-created projects (the misc project lives
 * under it). Explicit `NOVEN_PROJECTS_ROOT` wins; a custom `NOVEN_HOME` keeps
 * its projects inside that home; the default remains `~/诺文`.
 * @param env - process environment.
 * @param appHome - resolved ledger root for the same environment.
 * @returns absolute projects root.
 */
export function resolveProjectsRoot(
  env: NodeJS.ProcessEnv = process.env,
  appHome: string = resolveAppHome(env),
): string {
  const configured = env.NOVEN_PROJECTS_ROOT?.trim()
  if (configured !== undefined && configured !== '') return resolve(configured)
  const homeOverride = env.NOVEN_HOME?.trim()
  if (homeOverride !== undefined && homeOverride !== '') return join(appHome, 'projects')
  return join(homedir(), '诺文')
}

/**
 * Resolve the misc project root under the selected projects root.
 * @param env - process environment.
 * @param projectsRoot - resolved projects root for the same environment.
 * @returns absolute misc project directory.
 */
export function resolveMiscProjectRoot(
  env: NodeJS.ProcessEnv = process.env,
  projectsRoot: string = resolveProjectsRoot(env),
): string {
  return join(projectsRoot, DEFAULT_PROJECT_NAME)
}
