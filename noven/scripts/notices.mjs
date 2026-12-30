import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Packaging only the entry point dependencies misses browser code pulled in by
// the editor and the conversation renderer. Use the same graph as the build.
export async function writeNotices(root, dist, ...builds) {
  const dirs = new Set()
  for (const { metafile } of builds) {
    for (const output of Object.values(metafile.outputs)) {
      for (const path of Object.keys(output.inputs)) {
        const dir = path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]
        if (dir) dirs.add(dir)
      }
    }
  }
  const records = await Promise.all(
    [...dirs].sort().map(async (name) => {
      const folder = join(root, name)
      const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
      const files = (await readdir(folder, { withFileTypes: true }))
        .filter((item) => item.isFile() && /^(?:licen[sc]e|copying|copyright|notice)(?:[-.].+)?$/i.test(item.name))
        .map((item) => item.name)
        .sort()
      if (!files.length) throw new Error('Missing bundled license for ' + pkg.name)
      const notices = await Promise.all(files.map((file) => readFile(join(folder, file), 'utf8')))
      return [
        pkg.name + '@' + pkg.version,
        'https://www.npmjs.com/package/' + pkg.name + '/v/' + pkg.version,
        ...notices,
      ].join('\n')
    }),
  )
  await writeFile(join(dist, 'THIRD-PARTY-NOTICES.txt'), records.join('\n\n----\n\n') + '\n')
}
