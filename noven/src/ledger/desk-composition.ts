import { entryRole, launchFile } from './launch-files.ts'

type Item = {
  id: string
  path?: string
  isTheme?: boolean
  folderPath?: string
  portalTarget?: { id: string }
  fileKind?: string
  locked?: boolean
  unavailable?: boolean
  col: number
  row: number
  w: number
  h: number
}
export function fileOf(tile: Item) {
  return tile.unavailable
    ? ''
    : (tile.path ?? (tile.portalTarget?.id.startsWith('file-') ? tile.portalTarget.id.slice(5) : ''))
}

export function hasLaunchers(items: readonly Item[]) {
  return items.some((item) => launchFile(fileOf(item)))
}

/** Keep browsing folders, pictures and working files in separate rows on mixed media desks. */
export function mixedMedia(items: readonly Item[]) {
  let images = 0, folders = 0, other = 0
  for (const tile of items) {
    if (tile.isTheme || tile.portalTarget || tile.locked) return false
    if (tile.folderPath) folders++
    else if (tile.fileKind === 'image') images++
    else other++
  }
  return images >= 4 && folders > 0 && other > 0
}

/** Lay out the actual entries; never reorder their identities, create pages or change labels.
 * Reserve locked artwork first. Document groups do not grow to the width of an entire monitor. */
export function compose(
  items: readonly Item[],
  columns: number,
  seats: { fits(tile: Item): boolean; reserve(tile: Item): void },
) {
  const scripts: Item[] = [],
    manifests: Item[] = [],
    guides: Item[] = []
  const themes: Item[] = [],
    documents: Item[] = [],
    folders: Item[] = [],
    rest: Item[] = []
  for (const tile of items) {
    if (tile.locked) {
      seats.reserve(tile)
      continue
    }
    const path = fileOf(tile)
    const role = entryRole(path)
    if (tile.isTheme) themes.push(tile)
    else if (tile.folderPath) folders.push(tile)
    else if (role === 'action') (launchFile(path) === 'manifest' ? manifests : scripts).push(tile)
    else if (role === 'guide') guides.push(tile)
    else if (role !== 'config' && tile.fileKind !== 'code') documents.push(tile)
    else rest.push(tile)
  }
  const media = !scripts.length && !manifests.length && !guides.length && !themes.length
  if (media && !mixedMedia(items)) return false
  let row = 0
  function line(group: Item[], height = 2) {
    const width = Math.floor(columns / Math.max(2, group.length))
    let col = 0
    for (const item of group) {
      item.w = width
      item.h = height
      for (;;) {
        if (col + width > columns) {
          row += height
          col = 0
        }
        item.col = col
        item.row = row
        if (seats.fits(item)) break
        col++
      }
      seats.reserve(item)
      col += width
    }
    row += height
  }
  function rows(group: Item[], height = 2) {
    for (let i = 0; i < group.length; ) {
      const count = group.length - i === 4 ? 2 : 3
      line(group.slice(i, i + count), height)
      i += count
    }
  }

  if (media) {
    const photos = documents.filter(item => item.fileKind === 'image')
    for (const [group, height] of [[folders, 1], [photos, 2]] as const) {
      for (let i = 0; i < group.length; i += 4) line(group.slice(i, i + 4), height)
    }
    const compact = (item: Item) => item.fileKind === 'binary' || item.fileKind === 'html'
    rows(documents.filter(item => item.fileKind !== 'image' && !compact(item)))
    rows([...documents.filter(compact), ...rest], 1)
    return true
  }

  // Do not let a long list of scripts push the command selector or guide off screen.
  const lead = [scripts.shift(), manifests.shift(), guides.shift()].filter((tile): tile is Item => !!tile)
  const later = [...scripts, ...manifests, ...guides]
  while (lead.length < 3 && later.length) lead.push(later.shift()!)
  const remaining = documents.length + folders.length
  const fill =
    lead.length === 1
      ? remaining >= 2 && !themes.length
        ? 3
        : 2
      : lead.length === 2 && !themes.length && remaining === 1
        ? 3
        : 0
  while (lead.length < fill) {
    const beside = documents.shift() ?? folders.shift()
    if (!beside) break
    lead.push(beside)
  }
  rows(lead)
  rows(later)
  if (themes.length === 1) {
    const beside = documents.shift() ?? folders.shift()
    line(beside ? [...themes, beside] : themes, 3)
  } else rows(themes, 3)
  rows([...documents, ...folders, ...rest])
  return true
}
