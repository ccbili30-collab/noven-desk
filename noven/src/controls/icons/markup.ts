import { outlines, outline, type IconName } from './outlines.ts'

const cache = new Map<IconName,string>()

/** Embedded DOM version. Only the approved static shape and attribute literals enter markup. */
export function iconMarkup(id:string): string {
  const name:IconName=Object.hasOwn(outlines,id)?id as IconName:'file'
  const prior=cache.get(name)
  if(prior)return prior
  const [weight,...parts]=outline(name)
  const shapes=parts.map(([tag,attrs])=>{
    const fields=Object.entries(attrs).map(([key,value])=>`${key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())}="${value}"`).join(' ')
    return `<${tag} ${fields}/>`
  }).join('')
  const markup=`<svg data-icon="${name}" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${shapes}</svg>`
  cache.set(name,markup)
  return markup
}

/** Fixed room illustration. No attributes or text are supplied by projects or messages. */
export const deskLamp = `<defs>
    <radialGradient id="nv-lamp-pool" cx=".5" cy=".02" r=".95">
      <stop stop-color="var(--nv-accent)" stop-opacity=".75"/>
      <stop offset="1" stop-color="var(--nv-accent)" stop-opacity="0"/>
    </radialGradient>
  </defs>
   <line x1="4" y1="120" x2="164" y2="120" stroke="var(--nv-primary-text)" stroke-width="1.25" stroke-opacity="0.22"/>
  <g class="lamp-light">
    <path fill="url(#nv-lamp-pool)" d="M28 49H62L91 114H-1Z"/>
    <ellipse cx="45" cy="50" rx="10" ry="3" fill="var(--nv-accent)"/>
  </g>
  <g stroke="var(--nv-primary-text)" stroke-opacity="0.52">
    <path d="M18 82h56" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M27 82v38M65 82v38" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M27 104h38" stroke-width="1.2" stroke-opacity="0.45"/>
    <path d="M58 75h10v5a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z" fill="none" stroke-width="1.35"/>
  </g>
   <g stroke="var(--nv-primary-text)" stroke-opacity="0.62">
    <path d="M36 82h18M45 82V50" stroke-width="1.55" stroke-linecap="round"/>
    <path class="table-lamp-shade" d="M26 50a19 17 0 0 1 38 0Z" fill="var(--nv-pane)" stroke="var(--nv-primary-text)" stroke-width="1.5" stroke-linejoin="round"/>
  </g>
   <g stroke="var(--nv-primary-text)" stroke-opacity="0.58">
    <path d="M94 98V80a10 10 0 0 1 10-10h26a10 10 0 0 1 10 10v18" fill="var(--nv-pane)" stroke-width="1.5" stroke-linejoin="round"/>
    <rect x="88" y="94" width="58" height="11" rx="5.2" fill="var(--nv-surface)" stroke-width="1.5"/>
    <path d="M97 105 94 120M137 105 140 120" stroke-width="1.55" stroke-linecap="round"/>
  </g>
  <line data-wire="" x1="57" y1="50" x2="57" y2="65" stroke="var(--nv-secondary-text)" stroke-width="1.25"/>`.replace(/>\s+</g,'><')

/** A separate gradient lets the moving lamp overlap the original during hand-off. */
export const travellingLamp = `<svg viewBox="0 0 168 134" preserveAspectRatio="xMidYMax meet" fill="none">${deskLamp.replaceAll('nv-lamp-pool', 'nv-travelling-light')}</svg>`
