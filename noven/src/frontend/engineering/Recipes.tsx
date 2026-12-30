import { useState } from 'react'
import type { Recipe } from 'noven-protocol'
import { glyph, Button, Menu } from '../ui/primitives.tsx'
import { recipeLabel } from './api.ts'
import { labels as l } from './locales.ts'

/** Selecting a preset only populates the command field. The Run button remains the sole trigger. */
export function Recipes({ items, edit }: { items: Recipe[]; edit: (command: string) => void }) {
  const [open, show] = useState(false)
  return <Menu portal open={open} onClose={() => show(false)}
    anchor={<Button aria-haspopup="menu" size="sm" title={l.recipes} aria-label={l.recipes}
      onClick={() => show(!open)}>{glyph('command', 14)}<span>{l.recipes}</span>{glyph('down', 12)}</Button>}
    items={items.map(item => ({ id: item.key, label: recipeLabel(item) }))}
    onSelect={id => {
      show(false)
      const item = items.find(r => r.key === id)
      if (item) edit(item.command)
    }}/>
}
