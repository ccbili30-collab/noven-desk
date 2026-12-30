/** This fixture has no model or direct access to the candidate. Use the actual selected location. */
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { callNovenHost } from '../assets/novex-card-mcp/src/bridge-client.mjs'

const { prompt } = JSON.parse(readFileSync(0, 'utf8'))
const [_, path, number] = [...prompt.matchAll(/(\S+\/RoomEntrances\.tsx):(\d+):\d+/g)].at(-1) ?? []
assert.ok(path && /<circle>/.test(prompt))
const response = await callNovenHost('engineering', { action: 'inspect' })
assert.ok(response.ok, response.error)
const matches = response.trees.filter((row) => row.kind === 'managed' && prompt.includes(row.branch))
assert.equal(matches.length, 1)
const tree = matches[0].id
const read = await callNovenHost('engineering', { action: 'read', tree, path })
assert.ok(read.ok, read.error)
const lines = read.content.split('\n')
const line = Number(number) - 1
assert.match(lines[line], /data-tip=.*r="1\.8"/)
lines[line] = lines[line].replace('r="1.8"', 'r="1.3"')
const save = await callNovenHost('engineering', {
  action: 'save',
  tree,
  path,
  version: read.version,
  content: lines.join('\n'),
})
console.log(save.saved ? '副本的小点已缩小' : '未写入副本')
