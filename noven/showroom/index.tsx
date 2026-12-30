import { useState } from 'react'
import { WaterLight } from '../src/controls/icons/index.tsx'
import { createRoot } from 'react-dom/client'
import { asset } from '../src/frontend/art.ts'
import { injectNovenStyles } from '../src/frontend/style.ts'
import { SegmentedControl, Switch } from '../src/frontend/ui/primitives.tsx'
import { Stations } from './Stations.tsx'
import { Atlas, names } from './Atlas.tsx'
import { Scales } from './Scales.tsx'
import '../src/controls/styles/base.css'
import '../src/controls/styles/design-platform.css'
import '../src/controls/styles/focus.css'
import '../src/controls/styles/scrollbar.css'
import './museum.css'

const sections = [
  { value: 'live', label: '操作实物' },
  { value: 'icons', label: '图标册' },
  { value: 'scales', label: '尺度与颜色' },
] as const
type Section = (typeof sections)[number]['value']
function Museum() {
  const params = new URLSearchParams(location.hash.slice(1))
  const [section, select] = useState<Section>(
    sections.find((item) => item.value === params.get('view'))?.value ?? 'live',
  )
  const [dark, toggle] = useState(params.has('night'))
  const [rulers, outline] = useState(params.has('guides'))
  function state(next: Section, night: boolean, guides = rulers) {
    outline(guides)
    select(next)
    toggle(night)
    document.body.toggleAttribute('data-ds-dark-theme', night)
    if (next !== section) window.scrollTo({ top: 0 })
    location.replace('#view=' + next + (night ? '&night' : '') + (guides ? '&guides' : ''))
  }
  return (
    <div className="museum" data-guides={rulers || undefined}>
      <header className="museum-top">
        <div>
          <div className="museum-name">
            <img
              alt=""
              width={30}
              height={30}
              src={document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href}
            />
            诺文 <span>设计实物馆</span>
          </div>
          <SegmentedControl<Section>
            id="plates"
            label="分区"
            options={sections}
            value={section}
            onChange={(next) => state(next, dark)}
          />
          <div className="museum-settings">
            <label>
              标尺
              <Switch checked={rulers} label="显示点击范围" onChange={(next) => state(section, dark, next)} />
            </label>
            <label>
              暗色
              <Switch checked={dark} label="暗色" onChange={(next) => state(section, next)} />
            </label>
          </div>
        </div>
      </header>
      <main role="tabpanel" id={'plates-' + section + '-panel'} aria-labelledby={'plates-' + section}>
        {section === 'icons' ? <Atlas /> : section === 'scales' ? <Scales dark={dark} /> : <Stations />}
      </main>
      <footer>
        <span>诺文 · 电脑端</span>
        <span>{names.length} 枚图标　/　16 格图框</span>
      </footer>
    </div>
  )
}
declare const __OFFLINE_ASSETS__: string
injectNovenStyles()
// This offline document has no asset service. Embed the same typefaces and water texture as the product.
const sheet = document.getElementById('noven-shell-css')!
sheet.textContent = Object.entries(JSON.parse(__OFFLINE_ASSETS__) as Record<string, string>).reduce(
  (css, [name, url]) => css.replaceAll(asset(name), url),
  sheet.textContent ?? '',
)
document.body.toggleAttribute('data-ds-dark-theme', new URLSearchParams(location.hash.slice(1)).has('night'))
createRoot(document.getElementById('root')!).render(<><WaterLight/><Museum /></>)
if (location.protocol === 'http:') {
  const changes = new EventSource('/changes')
  changes.onmessage = () => location.reload()
  window.addEventListener('pagehide', () => changes.close(), { once: true })
}
