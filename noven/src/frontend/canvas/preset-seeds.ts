/**
 * [设计意图] 官方主题由随软件发布的完整资源包定义。先检查整包和布局，
 * 再走项目原有的文件、布局写入通道。生成的贴纸离线可用，重开不再套用模板。
 * @module noven-shell/client/canvas/preset-seeds
 */
import { asset } from '../art.ts'
import type { NovenShellLocaleKey, ShellT } from '../locales.ts'
import { THEME_CARD_TOKENS } from '../styles/tokens.ts'

interface Card {
  file: string
  name: NovenShellLocaleKey
  size: [number, number]
  icon: string
  col: number
  row: number
  w: number
  h: number
}

interface Pack {
  version: number
  id: string
  label: NovenShellLocaleKey
  order: number
  example: string
  header: { tall: boolean; page: number }
  alternateHeader?: { tall: boolean; page: number }
  alternate?: Card[]
  blank?: boolean
  sections: Card[][]
  artwork: string
}

async function resource(name: string) {
  const res = await fetch(asset(name))
  if (!res.ok) throw new Error('Missing theme asset: ' + name)
  return res
}

/** Discover only built-in bundles from the desktop asset service. */
export async function officialThemes(): Promise<Pack[]> {
  const packs: Pack[] = await (await resource('theme-catalog.json')).json()
  return packs.sort((a, b) => a.order - b.order)
}

/** Use the same localized section names in the gallery, dialog and on disk. */
export function describeTheme(pack: Pack, t: ShellT) {
  const label = (suffix: string) => t((pack.label + suffix) as NovenShellLocaleKey)
  return { id: pack.id, example: pack.example, alternate: !!pack.alternate, blank: !!pack.blank, title: label(''), desc: label('Desc'), def: label('Default'),
    spokes: label('Spokes').split('|'), artwork: pack.artwork,
    sample: (pack.sections[0] ?? []).map(({name,col,row,w,h})=>({name:t(name),col,row,w,h})) }
}

function validate(section: Card[]) {
  const used = new Set<number>()
  const names = new Set<string>()
  for (const { file, name, col, row, w, h, size } of section) {
    if (size.length !== 2 || !size.every(n => Number.isInteger(n) && n > 0)) throw new Error('Invalid card size')
    if (!/^[a-z0-9-]+\.html$/.test(file) || names.has(name) ||
        ![col, row, w, h].every(Number.isInteger) || col < 0 || row < 0 || w < 1 || h < 1 || col + w > 12 || row + h > 1000) {
      throw new Error('Invalid theme card: ' + file)
    }
    names.add(name)
    for (let y = row; y < row + h; y++) for (let x = col; x < col + w; x++) {
      const cell = y * 12 + x
      if (used.has(cell)) throw new Error('Overlapping theme cards: ' + file)
      used.add(cell)
    }
  }
}

// Embed only the media used by each document, so project copies work offline.
async function inlineImage(path: string) {
  const blob = await (await resource(path)).blob()
  if (!blob.size) throw new Error('Empty theme artwork: ' + path)
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}

/** Validate all sections and resolve their local artwork before touching the project. */
export async function prepareTheme(pack: Pack | undefined, title: string, t: ShellT, mode = '', alternate = false) {
  if (!pack || pack.version !== 2) throw new Error('Unknown theme template')
  const { spokes } = describeTheme(pack, t)
  if (spokes.length !== pack.sections.length || new Set(spokes).size !== spokes.length) throw new Error('Invalid theme sections')
  const empty = pack.blank && mode === 'empty'
  const sample = mode === 'sample'
  const sections = pack.sections.map((section, i) => {
    const cards = i === 0 && alternate && pack.alternate ? pack.alternate : section
    validate(cards)
    return empty ? [] : cards
  })
  const root = 'themes/' + pack.id + '/'
  const escaped = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const shell = await (await resource('theme-card.html')).text()
  const images = new Map<string, Promise<string>>()
  function image(name: string) {
    let result = images.get(name)
    if (!result) {
      result = inlineImage(root + name)
      images.set(name, result)
    }
    return result
  }
  const { page, tall } = alternate && pack.alternateHeader ? pack.alternateHeader : pack.header
  const suffix = String(page).padStart(2, '0') + (sample ? '-2.webp' : '-1.webp')
  const avatar = empty ? undefined : await image('avatar-' + suffix)
  const sky = empty ? undefined : await image('sky-' + suffix)
  const modules = await Promise.all(sections.flatMap((cards, index) => cards.map(async card => {
    const { file, name, size, icon, col, row, w, h } = card
    const rect = { col, row, w, h }
    const filename = sample ? file.replace('.html', '-sample.html') : file
    let body = await (await resource(root + filename)).text()
    const media = [...body.matchAll(/\{\{ART:([a-z0-9-]+\.webp)\}\}/g)]
    const urls = await Promise.all(media.map(match => image(match[1]!)))
    media.forEach((match, i) => { body = body.replaceAll(match[0], urls[i]!) })
    // Card styles live outside the editable body. A bound design can override
    // them without importing the other author's images or field values.
    const styles: string[] = []
    body = body.replace(/<style>([\s\S]*?)<\/style>/gu, (_, css: string) => {
      styles.push(css)
      return ''
    })
    const label = t(name)
    const content = shell.replace('{{STYLE}}', () => THEME_CARD_TOKENS)
      .replace('--design:', () => '--card-height:' + size[1] + ';--design:')
      .replaceAll('{{WIDTH}}', String(size[0]))
      .replace('</head>', () => '<style data-noven-design>' + styles.join('\n') + '</style>\n</head>')
      .replace('{{BODY}}', () => body.trim())
      .replaceAll('{{TITLE}}', () => escaped)
    if (!body.trim() || content.includes('{{ART:')) throw new Error('Missing card content: ' + file)
    return { spoke: spokes[index]!, label, rect, content, icon }
  })))
  return { spokes, modules, sky, avatar, tall }
}
