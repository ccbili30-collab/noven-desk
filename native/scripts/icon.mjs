import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { engine, profile, root } from './identity.mjs'

// Reuse the original Noven artwork and size matrix from noven/scripts/package.mjs.
const tmp = mkdtempSync(join(tmpdir(), 'noven-icon-'))
try {
  const iconSet = join(tmp, 'Noven.iconset')
  mkdirSync(iconSet)
  copyFileSync(
    join(root, '../noven/assets/noven-icon.png'),
    join(engine, 'resources/build', profile.packageName + '.png')
  )
  execFileSync('sips', [
    '-Z', '960', join(root, '../noven/assets/first-afternoon.png'),
    '--out', join(engine, 'resources/build/noven-afternoon.png')
  ], {stdio:'ignore'})
  for (const size of [16, 32, 128, 256, 512]) {
    for (const ratio of [1, 2]) {
      const file = 'icon_' + size + 'x' + size + (ratio === 1 ? '' : '@2x') + '.png'
      execFileSync('sips', [
        '-Z',
        String(size * ratio),
        join(root, '../noven/assets/noven-icon.png'),
        '--out',
        join(iconSet, file)
      ])
    }
  }
  execFileSync('iconutil', [
    '--convert',
    'icns',
    iconSet,
    '--output',
    join(engine, 'resources/build', profile.packageName + '.icns')
  ])
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
