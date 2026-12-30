import { useCallback, useState } from 'react'

type Operation = 'read' | 'approve' | 'stop' | 'archive' | 'link' | 'lookup'

/** Finish a request with its own outcome. A refresh, a retry still in flight,
 * or unrelated work cannot make an earlier, unsuccessful action look resolved. */
export function useIssues() {
  const [current, set] = useState<Partial<Record<Operation,string>>>({})
  const finish = useCallback((operation: Operation, failure?: unknown) => {
    const message = failure === undefined ? '' : failure instanceof Error ? failure.message : String(failure)
    set(previous => {
      if ((previous[operation] || '') === message) return previous
      const next = { ...previous }
      if (message) next[operation] = message
      else delete next[operation]
      return next
    })
  },[])
  return { issues: Object.values(current), finish }
}
