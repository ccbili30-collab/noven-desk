import { watch, type FSWatcher } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { isAuthorizedProjectRoot, checkedDirectory, projectParts } from 'noven-ledger'
import { observedFolderLimit } from 'noven-ledger/workspace-model'
import type { WorkHost } from 'noven-host'

/**
 * [设计意图] 只关注当前项目、打开的工作台、展开的树枝和正在编辑的文稿所在目录。
 * 系统通知不授予新路径的访问权。收到通知后仍由原来的作品接口重读、验证文件身份。
 */
export async function observeFolders(ctx: WorkHost, params: URLSearchParams, response: ServerResponse) {
  const candidate = params.get('root')
  if (!candidate) return
  const root = await isAuthorizedProjectRoot(ctx, candidate)
  if (!root || response.destroyed) return
  const watchers: FSWatcher[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const refresh = () => {
    if (timer || response.destroyed) return
    timer = setTimeout(() => {
      timer = undefined
      if (!response.destroyed) response.write('data: "files"\n\n')
    }, 200)
  }
  response.once('close', () => {
    clearTimeout(timer)
    for (const watcher of watchers) watcher.close()
  })
  for (const folder of new Set(['', ...params.getAll('dir').slice(0, observedFolderLimit)])) {
    try {
      const dir = folder ? await checkedDirectory(root, projectParts(folder)) : root
      if (response.destroyed) return
      const listener = watch(dir, { persistent: false }, (_event, name) => {
        if (name?.startsWith('.') && name !== '.noven.json') return
        refresh()
      })
      listener.once('error', () => { listener.close(); refresh() })
      watchers.push(listener)
    } catch { /* A missing subdirectory can still be restored under its visible parent. */ }
  }
  // 展开目录到系统开始监听之间也可能有人保存。订阅就绪后补读一次，复用同一轮合并刷新。
  if (watchers.length > 0 && params.has('dir')) refresh()
}
