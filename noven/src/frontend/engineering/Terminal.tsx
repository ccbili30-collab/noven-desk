/**
 * [设计意图] 操作者切换目录、收起面板、刷新页面时，任务继续在原目录运行。
 * 复用 Orca 的独立终端、尺寸适配和历史回放思路，改走诺文的本机窗口通道。
 * 回看只保留最近输出，避免把机密写进项目。历史输出不能重新向进程发送输入。
 * 只有原运行编号可以接收按键。连接中断只能重新连接，绝不重试命令。
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { TerminalAction, TerminalRun, TerminalSnapshot } from 'noven-protocol'
import { subscribeDisplayPreferences } from '../palettes.ts'
import { subscribeNovenColorScheme } from '../editor-theme.ts'
import type { Call } from './api.ts'
import { labels as l, message } from './locales.ts'

// Resolve the central CSS colors (including custom color-mix) to the sRGB triples used by xterm.
function theme(el: HTMLElement) {
  const marker = document.createElement('span')
  const context = document.createElement('canvas').getContext('2d')!
  el.append(marker)
  const color = (name: string) => {
    marker.style.color = 'var(--nv-' + name + ')'
    context.fillStyle = getComputedStyle(marker).color
    context.fillRect(0, 0, 1, 1)
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data
    return 'rgb(' + [r, g, b].join(', ') + ')'
  }
  const colors = {
    background: color('surface'), foreground: color('primary-text'), cursor: color('accent-deep'),
    cursorAccent: color('surface'), selectionBackground: color('accent-soft'),
    green: color('accent-deep'), red: color('danger'), yellow: color('warn'),
  }
  marker.remove()
  return colors
}

export interface Feed {
  api: Call
  id: string | undefined
  readOnly: boolean
  refresh: number
  change: (runs: TerminalRun[]) => void
  fail: (reason: string) => void
}

export function Terminal({ api, id, refresh, change, fail, readOnly }: Feed) {
  const host = useRef<HTMLDivElement>(null)
  const [older, setOlder] = useState(false)
  useLayoutEffect(() => {
    const view = host.current!
    const cancel = new AbortController()
    const { signal } = cancel
    const term = id ? new XTerm({
      disableStdin: true, fontSize: 13, lineHeight: 1.22, scrollback: 4000, cursorBlink: false,
      fontFamily: getComputedStyle(view).fontFamily, minimumContrastRatio: 4.5,
      theme: theme(view), linkHandler: { activate() {} },
    }) : undefined
    const fit = new FitAddon()
    let frame = 0
    let running = false
    let chain = Promise.resolve()
    function send(action: TerminalAction) {
      if (!running || signal.aborted) return
      chain = chain.then(async () => {
        if (!signal.aborted && running) await api(action, signal)
      }).catch(() => { if (!signal.aborted && running) fail(l.problem.input) })
    }
    const resize = () => {
      if (id && term && running) send({ op: 'resize', id, cols: Math.min(term.cols, 500), rows: Math.min(term.rows, 200) })
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { if (view.clientWidth && view.clientHeight) fit.fit() })
    })
    const onTheme = () => { if (term) term.options.theme = theme(view) }
    const off = [subscribeNovenColorScheme(onTheme), subscribeDisplayPreferences(onTheme)]
    if (term && id) {
      term.loadAddon(fit)
      term.open(view)
      if (view.clientWidth && view.clientHeight) fit.fit()
      observer.observe(view)
      term.onResize(resize)
      term.onData(text => {
        for (let i = 0; i < text.length;) {
          let end = Math.min(i + 8192, text.length)
          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--
          send({ op: 'write', id, text: text.slice(i, end) })
          i = end
        }
      })
    }
    setOlder(false)
    const listen = async () => {
      let version: number | undefined
      let cursor = 0
      while (!signal.aborted) {
        const next: TerminalSnapshot = await api({ op: 'runs', cursor, ...(id && { id }), ...(version !== undefined && { version }) }, signal)
        if (signal.aborted) return
        const first = version === undefined
        if (next.version === version) continue
        version = next.version
        cursor = next.cursor
        change(next.runs)
        const current = next.runs.find(row => row.id === id)
        if (!term || !current) continue
        const wasRunning = running
        if (next.truncated || current.state !== 'running' || next.version < 0) {
          term.options.disableStdin = true
          running = false
        }
        if (next.truncated) { term.reset(); setOlder(true) }
        if (next.output) await new Promise<void>(done => term.write(next.output, done))
        if (signal.aborted) return
        running = current.state === 'running' && !readOnly && next.version >= 0
        if (running && (!wasRunning || next.truncated)) {
          term.options.disableStdin = false
          resize()
          if (current.command === null && (!first || document.activeElement === document.body)) term.focus()
        }
      }
    }
    void listen().catch(error => {
      if (signal.aborted) return
      running = false
      if (term) term.options.disableStdin = true
      fail(error instanceof TypeError ? l.interrupted : message(error))
    })
    return () => {
      cancel.abort()
      cancelAnimationFrame(frame)
      for (const unsubscribe of off) unsubscribe()
      observer.disconnect()
      term?.dispose()
    }
  }, [api, id, refresh, change, fail, readOnly])

  return <div className="nv-engine-output" hidden={!id} role="region" aria-label={l.output}>
    {older && <small>{l.older}</small>}
    <div className="nv-engine-screen" ref={host}/>
  </div>
}
