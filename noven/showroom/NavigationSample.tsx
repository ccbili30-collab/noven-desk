import { useLayoutEffect, useRef, useState } from 'react'
import { zh } from '../src/frontend/locales.ts'
import { CreateProjectAction, Fold, ProjectBook, TreeEntryFace } from '../src/frontend/ui/Navigation.tsx'
import { RoomEntrances } from '../src/frontend/ui/RoomEntrances.tsx'
import { Button, SegmentedControl } from '../src/frontend/ui/primitives.tsx'

const modes = [
  { value: 'original', label: '原色' },
  { value: 'flat', label: '纯色' },
  { value: 'gray', label: '去色' },
] as const
type Mode = (typeof modes)[number]['value']
const book = '潮汐来信'
const folder = '世界观'
const create = '开始创作'

/** Measurements come from the mounted controls, including their actual clickable bounds. */
function measure(side: HTMLElement) {
  const selected = side.querySelector<HTMLElement>('[aria-current=page]')
  const icon = selected?.querySelector('svg')
  const name = selected?.querySelector('.nv-stree-root-lbl,.nv-stree-lbl')
  if (!selected || !icon || !name) return []
  const { width, height } = icon.getBoundingClientRect()
  const font = getComputedStyle(name)
  const left = side.getBoundingClientRect().left
  return [
    ['图标', Math.round(width) + ' × ' + Math.round(height)],
    ['图标中心', Math.round(icon.getBoundingClientRect().left + width / 2 - left)],
    ['文字起点', Math.round(name.getBoundingClientRect().left - left)],
    ['行高', Math.round(selected.getBoundingClientRect().height)],
    ['字号', parseFloat(font.fontSize)],
    ['字重', font.fontWeight],
  ] as const
}

export function NavigationSample() {
  const side = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>('original')
  const [current, choose] = useState(book)
  const [open, unfold] = useState(true)
  const [inside, expand] = useState(true)
  const [readings, read] = useState<ReturnType<typeof measure>>([])
  const [action, inspect] = useState('')
  const [split, divide] = useState(false)
  const starting = current === create
  useLayoutEffect(() => {
    const node = side.current!
    const observer = new ResizeObserver(() => read(measure(node)))
    observer.observe(node)
    read(measure(node))
    return () => observer.disconnect()
  }, [current, open, inside])
  const item = (name: string) => (
    <div className="nv-stree-node" key={name}>
      <div className={'nv-stree-row' + (name === current ? ' is-active' : '')}>
        {name === folder && <Fold open={inside} toggle={() => expand(!inside)} />}
        <Button
          variant="plain"
          className="nv-stree-main"
          title={name}
          aria-label={name}
          aria-current={name === current ? 'page' : undefined}
          onClick={() => choose(name)}
        >
          <TreeEntryFace name={name} folder={name === folder ? (inside ? 'folioOpen' : 'folio') : undefined} />
        </Button>
      </div>
      {name === folder && inside && (
        <div className="nv-stree-children">{['港口.md', '灯塔开放时间（修改稿）.md'].map(item)}</div>
      )}
    </div>
  )
  return (
    <section>
      <div className="museum-nav-heading">
        <h2>导航与材质</h2>
        <SegmentedControl<Mode> id="lighting" label="左栏材质" options={modes} value={mode} onChange={setMode} />
      </div>
      <div
        className="museum-nav"
        role="tabpanel"
        id={'lighting-' + mode + '-panel'}
        aria-labelledby={'lighting-' + mode}
      >
        <div className="nv-side" ref={side} data-lighting={mode}>
          <CreateProjectAction t={key => zh[key]} active={starting || split} open={split}
            onClick={() => { if (starting) choose(book); else divide(true) }}
            onChoose={section => {
              divide(false)
              choose(create)
              inspect(section === 'project' ? '新建项目' : '配置智能体')
            }}
          />
          <div className="nv-stree">
            <div className={'nv-stree-root-row nv-project-row' + (current === book ? ' is-active' : '')}>
              <ProjectBook name={book} current={current === book} onClick={() => { divide(false); choose(book) }} />
              <Fold open={open} toggle={() => unfold(!open)} />
            </div>
            {open && <div className="nv-stree-trunk">{[folder, '序章.md', '节奏.md'].map(item)}</div>}
          </div>
        </div>
        <div className="museum-material" data-entry={starting || undefined}>
          {starting ? (
            <>
              <div className="museum-doors">
                <RoomEntrances
                  t={(key) => zh[key]}
                  create={() => inspect('新建项目')}
                  configure={() => inspect('配置智能体')}
                />
              </div>
              <span role="status">{action}</span>
            </>
          ) : (
            <div className="museum-ruler">
              <h3>{current}</h3>
              {readings.length ? (
                <dl>
                  {readings.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>
                        {value}
                        {label !== '字重' && ' 像素'}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p>已收起</p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
