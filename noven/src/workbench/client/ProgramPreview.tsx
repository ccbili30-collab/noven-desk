/** [设计意图] 打开文件、阅读卡片和查看源码都不启动程序。仅在用户点运行后挂载，
 * 停止或换到另一份程序时销毁运行环境。父级的排版和主题刷新不重启当前程序。 */
import { createContext, useCallback, useRef, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import type { programZh } from './locales.ts'
import { Button, glyph } from 'noven-controls'

type Mode = 'idle' | 'run' | 'source'
export interface Player {
  mode: Mode
  editable: boolean
  change(mode: Mode): void
}

/** A focused program can lend its commands to one title bar. The player keeps its state. */
interface ProgramTools {
  beforePreview(): Promise<boolean>
  show?: (player: Player | undefined) => void
  cover?: (title: string, start: () => void) => ReactNode
}
export const ProgramBar = createContext<ProgramTools | undefined>(undefined)

/** The caller keys each player by document identity, including the embedded source revision. */
export function ProgramPreview({
  caption,
  title,
  t,
  source,
  sourceLabel,
  children,
}: {
  caption: string
  title: string
  t: (key: keyof typeof programZh) => string
  source?: ReactNode
  sourceLabel?: string
  children: ReactNode
}) {
  const [mode, setMode] = useState<Mode>('idle')
  const tools = useContext(ProgramBar)
  const beforePreview = tools?.beforePreview
  const waiting = useRef(false)
  // [设计意图] 源码仍在写入时，编辑器要留在原位。切到预览只回到封面，
  // 不用旧稿替代未保存的输入，也不会顺便执行程序。
  const change = useCallback(
    async (next: Mode) => {
      if (waiting.current) return
      if (mode === 'source' && next !== 'source' && beforePreview) {
        waiting.current = true
        try {
          if (!(await beforePreview())) return
        } finally {
          waiting.current = false
        }
      }
      setMode(next)
    },
    [mode, beforePreview],
  )
  const show = tools?.show
  const editable = !!source
  useLayoutEffect(() => {
    if (!show) return
    show({ mode, change, editable })
    return () => show(undefined)
  }, [mode, editable, show, change])
  const actions = (
    <div className="nv-fp-bar-acts">
      <Button
        variant={mode === 'run' ? 'outline' : 'primary'}
        size="sm"
        onClick={() => change(mode === 'run' ? 'idle' : 'run')}
      >
        {t(mode === 'run' ? 'spatial.focus.stop' : 'spatial.focus.run')}
      </Button>
      {source && (
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={mode === 'source'}
          onClick={() => change(mode === 'source' ? 'idle' : 'source')}
        >
          {sourceLabel ?? t('spatial.focus.source')}
        </Button>
      )}
    </div>
  )
  return (
    <div className="nv-fp-media-wrap" data-program={mode}>
      {!show && (
        <div className="nv-fp-bar">
          <span className="nv-fp-meta">{caption}</span>
          {actions}
        </div>
      )}
      {mode === 'run' ? (
        children
      ) : mode === 'source' ? (
        source
      ) : (
        <div className="nv-fp-center">
          {tools?.cover ? (
            tools.cover(title, () => change('run'))
          ) : (
            <div className="nv-program-cover" aria-label={t('spatial.focus.idle')}>
              {glyph('globe', 32)}
              <strong>{title}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
