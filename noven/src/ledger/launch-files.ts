/** Shared by the workspace projection and the native inspector. A hint is not execution authority. */
const scripts: Readonly<Record<string, string>> = {
  command: 'zsh',
  sh: 'sh',
  bash: 'bash',
  zsh: 'zsh',
  py: 'python3',
  pyw: 'python3',
  js: 'node',
  mjs: 'node',
  cjs: 'node',
  rb: 'ruby',
  php: 'php',
  bat: 'cmd',
  cmd: 'cmd',
  ps1: 'powershell',
}

export function launchFile(path: string) {
  const file = path.split('/').at(-1)!
  if (['package.json', 'Makefile', 'Cargo.toml', 'go.mod'].includes(file)) return 'manifest'
  const suffix = file.split('.').at(-1)!.toLowerCase()
  if (!file.includes('.') || !Object.hasOwn(scripts, suffix)) return
  if (
    !/^(?:command|sh|bash|zsh|cmd|bat|ps1)$/.test(suffix) &&
    !/^(?:(?:main|index|server|run|start|launch|app|dev|build|test|manage)(?:[._ -]|$)|启动|开启|运行|构建|测试|打开|预览)/i.test(
      file,
    )
  )
    return
  return scripts[suffix]
}

export function entryRole(path: string) {
  const file = path.split('/').at(-1)!
  if (launchFile(file)) return 'action'
  if (/^(readme\b|说明|指南|使用手册|项目介绍|入门)/i.test(file)) return 'guide'
  if (/\.(?:json|toml|yaml|yml|ini|cfg|lock|config\.\w+)$/i.test(file)) return 'config'
  return 'file'
}
