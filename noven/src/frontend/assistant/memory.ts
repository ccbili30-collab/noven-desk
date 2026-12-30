/** Storage is window-specific on the web. The packaged single-window profile can reopen its
 * unsent text. Never persist permissions, live references or automatic submissions. */
function area() {
  return document.documentElement.hasAttribute('data-native-window') ? localStorage : sessionStorage
}
const temporary = new Map<string, string>()
export function saved(key: string) {
  const fallback = temporary.get(key)
  if (fallback !== undefined) return fallback
  try {
    return area().getItem(key) ?? ''
  } catch {
    return ''
  }
}
/** A failed explicit preference change must leave the current choice intact. */
export function persist(key: string, value: string) {
  try {
    if (value) area().setItem(key, value)
    else area().removeItem(key)
    temporary.delete(key)
    return true
  } catch {
    return false
  }
}

export function stash(key: string, value: string) {
  if (persist(key, value)) return true
  temporary.set(key, value)
  return false
}

/** A replacement folder at the same path must not inherit the old recipients or drafts. */
export function chatScope(row: { root: string; id?: string | undefined; directoryId?: string | undefined }) {
  return 'noven.chat.' + JSON.stringify([row.root, row.id, row.directoryId])
}
export const openChatKey = 'noven.chat.visible.v1'
