import { NavigationSample } from './NavigationSample.tsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { ActionButton, type Hit } from '../src/frontend/ui/Actions.tsx'

const palette = [
  ['surface', '表面'],
  ['pane', '内容底'],
  ['primary-text', '正文'],
  ['secondary-text', '次文'],
  ['accent', '强调底'],
  ['on-accent', '强调底上文字'],
  ['accent-ink', '强调文字'],
  ['accent-soft', '选中'],
  ['divider', '分隔'],
  ['danger', '危险'],
  ['danger-soft', '危险背景'],
  ['warn', '提醒'],
] as const
const times = [
  ['micro', '指向'],
  ['fast', '短反馈'],
  ['ui', '面板'],
  ['scene', '空间'],
  ['ceremony', '入场'],
] as const
const hits: [Hit, string][] = [
  [24, '紧凑 · 树行'],
  [28, '常规 · 工具'],
  [32, '主要 · 操作'],
  [36, '导航 · 入口'],
]
function Swatch({ name, label, dark }: { name: string; label: string; dark: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [rgb, set] = useState('')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const color = getComputedStyle(el).backgroundColor
    const context = document.createElement('canvas').getContext('2d')
    if (!context) return
    context.fillStyle = color
    context.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
    const value = [r!, g!, b!, ...(a === 255 ? [] : [a!])].map((x) => x.toString(16).padStart(2, '0')).join('')
    set('#' + value.toUpperCase())
  }, [dark, name])
  return (
    <div className="museum-swatch">
      <div ref={ref} style={{ backgroundColor: 'var(--nv-' + name + ')' }} />
      <div>
        <strong>{label}</strong>
        <code>{rgb}</code>
      </div>
    </div>
  )
}

export function Scales({ dark }: { dark: boolean }) {
  const [selected, select] = useState(28)
  const [timescale, setTimes] = useState<string[]>([])
  useLayoutEffect(() => {
    const style = getComputedStyle(document.body)
    setTimes(
      times.map(([key]) =>
        style
          .getPropertyValue('--nv-dur-' + key)
          .trim()
          .replace('ms', ' 毫秒'),
      ),
    )
  }, [])
  return (
    <div className="museum-scales">
      <NavigationSample />
      <section>
        <h2>点击范围</h2>
        <div className="museum-sizes">
          {hits.map(([size, label]) => (
            <div key={size}>
              <span className="museum-grid">
                <ActionButton
                  action="create"
                  label={label}
                  hit={size}
                  aria-pressed={selected === size}
                  onClick={() => select(size)}
                />
              </span>
              <strong>{label}</strong>
              <code>
                {size} × {size}
              </code>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>界面颜色</h2>
        <div className="museum-swatches">
          {palette.map(([key, label]) => (
            <Swatch key={key} name={key} label={label} dark={dark} />
          ))}
        </div>
      </section>
      <section>
        <h2>动作时长</h2>
        <div className="museum-timing">
          {times.map(([key, label], i) => (
            <div key={key}>
              <strong>{label}</strong>
              <code>{timescale[i]}</code>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
