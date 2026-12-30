/**
 * [设计意图] 晚开的窗口只恢复已经离开的窗口留下的版本。每份草稿单独占用，
 * 两个窗口仍然可以各写一份。同一窗口搬家时能接手自己的记录。关闭或崩溃后
 * 浏览器自动解除占用，不用猜测用户写作间隔，也不把窗口状态写进作品。
 */
function hold(name: string, locks?: LockManager) {
  const released = Promise.withResolvers<void>()
  const granted = Promise.withResolvers<boolean>()
  if (locks) {
    void locks.request(name, { ifAvailable: true }, async lock => {
      granted.resolve(lock !== null)
      if (lock) await released.promise
    }).catch(() => granted.resolve(false))
  } else {
    // Read old, unclaimed drafts in browsers without the Web Locks API.
    granted.resolve(true)
  }
  return { users: 0, ready: granted.promise, end: released.resolve }
}

const local = new Map<string, ReturnType<typeof hold>>()

/** @returns A non-blocking claim. The same window can reopen the version at its new address. */
export function claimDraft(name: string) {
  const claim = local.get(name) ?? hold(name, typeof navigator === 'undefined' ? undefined : navigator.locks)
  local.set(name, claim)
  claim.users++
  return {
    ready: claim.ready,
    release() {
      if (--claim.users === 0) {
        local.delete(name)
        claim.end()
      }
    },
  }
}
