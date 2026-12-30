/** Artwork is inert. The owning control supplies its accessible name and hit area. */
import { createElement } from 'react'
import { outline, type IconName } from './outlines.ts'
import type { IconProps } from './props.ts'
export type { IconName } from './outlines.ts'

export function Icon({ name, size = 16, className }: IconProps & { name: IconName }) {
  const [stroke, ...parts] = outline(name)
  return (
    <svg
      data-icon={name}
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {parts.map(([tag, attr], key) => createElement(tag, { ...attr, key }))}
    </svg>
  )
}

/** Short form for menu rows and leading decorations. */
export function glyph(name: IconName, size = 16) {
  return <Icon name={name} size={size} />
}

/** Use only the sunlit reflections of the water texture, leaving the ground colour to the theme. */
export function WaterLight() {
  return <svg width="0" height="0" aria-hidden="true" focusable="false" className="nv-water-light">
    <defs><filter id="nv-sun-on-water" colorInterpolationFilters="sRGB">
      <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.14 0 0 0 -.14"/>
    </filter></defs>
  </svg>
}
