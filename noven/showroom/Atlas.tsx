import { useLayoutEffect, useRef, useState } from 'react'
import { outlines, type IconName } from '../src/controls/icons/outlines.ts'
import { glyph, Button, Input } from '../src/frontend/ui/primitives.tsx'
import { actions, command, type ActionName } from '../src/frontend/ui/action-locales.ts'
import { ActionButton } from '../src/frontend/ui/Actions.tsx'
import { captions } from './captions.ts'

export const names = Object.keys(outlines) as IconName[]
const commands = (Object.keys(actions) as ActionName[]).map(command)
const uses = (name: IconName) => commands.filter((item) => item.icon === name)

function Specimen({ name }: { name: IconName }) {
  const [label, guide] = captions[name]
  const rows = uses(name)
  const artwork = useRef<HTMLDivElement>(null)
  const [size, write] = useState('')
  useLayoutEffect(() => {
    const box = artwork.current?.querySelector('svg')?.getBBox()
    if (box) write([box.width, box.height].map((n) => Number(n.toFixed(2))).join(' × '))
  }, [name])
  return (
    <aside className="museum-spec" aria-live="polite">
      <header>
        <h2>{label}</h2>
        {glyph(name)}
      </header>
      <div className="museum-zoom" ref={artwork}>
        {glyph(name, 192)}
      </div>
      <dl>
        <div>
          <dt>原始图框</dt>
          <dd>16 × 16</dd>
        </div>
        <div>
          <dt>图形范围 · 不含描边</dt>
          <dd>{size}</dd>
        </div>
        <div>
          <dt>笔画基准</dt>
          <dd>{outlines[name][0]}</dd>
        </div>
      </dl>
      <p>{guide}</p>
      {!!rows.length && (
        <section>
          <h3>产品中的动作</h3>
          <ul>
            {rows.map((row) => (
              <li key={row.id}>{row.label}</li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}

export function Atlas() {
  const [query, search] = useState('')
  const [name, choose] = useState<IconName>('assistant')
  const needle = query.trim().toLocaleLowerCase()
  const results = names.filter((key) =>
    [key, captions[key][0], ...uses(key).map((item) => item.label)].some((title) =>
      title.toLocaleLowerCase().includes(needle),
    ),
  )
  const selected = results.includes(name) ? name : results[0]
  return (
    <div className="museum-atlas">
      <section className="museum-list">
        <div className="museum-sort">
          <Input
            type="search"
            aria-label="查找图标"
            icon={glyph('search')}
            value={query}
            placeholder="找图标或动作"
            onChange={(e) => search(e.target.value)}
          />
          <span>{results.length} 枚</span>
        </div>
        <div className="museum-icons">
          {results.map((key) => (
            <Button
              key={key}
              variant="plain"
              className="museum-tile"
              aria-pressed={selected === key}
              title={captions[key][0]}
              onClick={() => choose(key)}
            >
              {glyph(key)}
              <span>{captions[key][0]}</span>
            </Button>
          ))}
        </div>
        {!results.length && <ActionButton action="clear" caption="清除搜索" onClick={() => search('')} />}
      </section>
      {selected && <Specimen name={selected} />}
    </div>
  )
}
