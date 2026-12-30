// Publish only an archive that can be expanded and started under a clean identity.
import { execFileSync } from 'node:child_process'
import {
  readFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { engine, profile, root } from './identity.mjs'

const target = join(root, 'release', profile.version)
const cache = join(root, 'cache')
const name = profile.name + '.app'
const archive = profile.name.replaceAll(' ', '-') + '-' + profile.version + '-arm64.zip'
const app = join(engine, 'dist/mac-arm64', name)
if (existsSync(target)) throw new Error('交付目录已存在，请先将旧包另存。')
mkdirSync(cache, { recursive: true })
mkdirSync(join(root, 'release'), { recursive: true })
const stage = mkdtempSync(join(cache, 'archive-'))
const run = (tool, args) => execFileSync(tool, args, { cwd: stage, stdio: 'inherit' })
const inspect = (file, ...args) => run(process.execPath, [join(root, 'scripts', file), ...args])
try {
  inspect('verify-mac.mjs', app)
  run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive])
  const guide = join(root, '试用说明.txt')
  run('/usr/bin/zip', ['-q', '-j', archive, guide])
  run('/usr/bin/ditto', ['-x', '-k', archive, '.'])
  if (!readFileSync(join(stage, '试用说明.txt')).equals(readFileSync(guide))) {
    throw new Error('压缩包内的试用说明与当前版本不符。')
  }
  const unpacked = join(stage, name)
  inspect('verify-mac.mjs', unpacked)
  inspect('check-isolation.mjs', unpacked, '--blank')
  inspect('check-isolation.mjs', unpacked)
  inspect('check-isolation.mjs', unpacked, '--page')
  inspect('check-isolation.mjs', unpacked, '--keep-all')
  inspect('check-isolation.mjs', unpacked, '--other-page')
  inspect('check-isolation.mjs', unpacked, '--library')
  const checksum = execFileSync('/usr/bin/shasum', ['-a', '256', archive], { cwd: stage })
  writeFileSync(join(stage, archive + '.sha256'), checksum, { flag: 'wx' })
  if (existsSync(target)) throw new Error('交付目录已被占用。')
  renameSync(stage, target)
  console.log(join(target, archive), join(target, name))
} finally {
  rmSync(stage, { recursive: true, force: true })
}
