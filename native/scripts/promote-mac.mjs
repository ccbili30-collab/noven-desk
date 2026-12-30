// The build owns only its output directory. Releases and installed apps have separate lifetimes.
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempSync, realpathSync, renameSync, rmSync, rmdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { engine, profile } from './identity.mjs'
import { pinnedIdentity, verifyRequirement } from './mac-signing.mjs'

/**
 * Replace only an idle generated bundle. Keep the previous build if moving the candidate fails.
 * @param {string} candidate Verified package on the build volume.
 * @param {string} target Generated application to replace.
 */
export function replaceBuild(candidate, target) {
  const parent = dirname(target)
  if (realpathSync(parent) !== parent || realpathSync(candidate) !== candidate ||
      candidate === target || basename(candidate) !== basename(target) ||
      !lstatSync(candidate).isDirectory()) {
    throw new Error('打包目录无效。')
  }
  const old = lstatSync(target, { throwIfNoEntry: false })
  if (!old) return renameSync(candidate, target)
  if (!old.isDirectory() || old.uid !== process.getuid()) throw new Error('原构建目录归属异常。')
  const id = execFileSync('/usr/bin/plutil', [
    '-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(target, 'Contents/Info.plist')
  ], { encoding: 'utf8' }).trim()
  if (id !== profile.appId) throw new Error('构建目录内有其他应用。')
  const running = execFileSync('/bin/ps', ['-axww', '-o', 'comm='], { encoding: 'utf8' })
  if (running.includes(target + '/')) throw new Error('构建目录中的诺文正在运行，请先保存并退出。')
  const backup = mkdtempSync(join(parent, '.replacing-'))
  const original = join(backup, basename(target))
  renameSync(target, original)
  try {
    renameSync(candidate, target)
  } catch (error) {
    renameSync(original, target)
    rmdirSync(backup)
    throw error
  }
  rmSync(original, { recursive: true })
  rmdirSync(backup)
}

if (import.meta.main) {
  const candidate = resolve(process.argv[2])
  const target = join(engine, 'dist/mac-arm64', profile.name + '.app')
  verifyRequirement(candidate, profile.appId, pinnedIdentity())
  replaceBuild(candidate, target)
}
