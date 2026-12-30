import { launchFile } from 'noven-ledger/workspace-board'
import type { Recipe } from 'noven-protocol'
import { quotePosixShellUnlessPlain } from './orca/shell-argument.ts'
import { EngineeringError } from './native.ts'
import type { SourceFile } from './source.ts'
export type Definition = Pick<Recipe, 'id' | 'command' | 'detail' | 'label'>

export function quote(value: string) {
  if (/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) throw new EngineeringError('invalid')
  if (process.platform !== 'win32') return quotePosixShellUnlessPlain(value)
  if (/["%!^&|<>()]/.test(value)) throw new EngineeringError('invalid')
  return '"' + value + '"'
}

export function nativeTasks({ name, content }: SourceFile): Definition[] {
  if (name === 'Cargo.toml')
    return [
      { id: 'run', command: 'cargo run' },
      { id: 'build', command: 'cargo build' },
      { id: 'test', command: 'cargo test' },
    ]
  if (name === 'go.mod')
    return [
      { id: 'run', command: 'go run .' },
      { id: 'build', command: 'go build ./...' },
      { id: 'test', command: 'go test ./...' },
    ]
  if (name === 'Makefile') {
    const targets = new Set(
      [...content.matchAll(/^(dev|start|run|serve|test|check|build|all|install)\s*:(?!=)/gm)].map((match) => match[1]!),
    )
    return [...targets].map((label) => ({
      id: label === 'test' || label === 'build' || label === 'check' || label === 'install' ? label : 'run',
      command: 'make -f ./Makefile ' + label,
      label,
    }))
  }
  let tool = launchFile(name)
  if (!tool || tool === 'manifest') return []
  const win = process.platform === 'win32'
  if (tool === 'cmd' || tool === 'powershell') {
    if (!win) return []
    tool = tool === 'powershell' ? 'powershell.exe -NoProfile -File' : 'call'
  } else if (win && tool === 'python3') tool = 'python'
  else if (['sh', 'zsh', 'bash'].includes(tool)) {
    const shell = /^#!\s*(?:\/usr\/bin\/env\s+|\/(?:usr\/)?bin\/)(bash|sh|zsh)\b/.exec(content)
    if (shell) tool = shell[1]!
  }
  const id = /^(?:test\b|测试)/i.test(name) ? 'test' : /^(?:build\b|构建)/i.test(name) ? 'build' : 'run'
  return [{ id, command: tool + ' ' + quote('./' + name), label: name }]
}
