/** Milliseconds shared by animated controls and the stylesheet delivered to the desk. */
export const duration = {
  lead: 20,
  stagger: 30,
  swap: 70,
  micro: 120,
  fade: 140,
  fast: 150,
  snap: 160,
  switch: 180,
  ui: 190,
  shift: 200,
  panel: 220,
  scene: 240,
  lift: 260,
  ceremony: 280,
  hint: 420,
  dissolve: 300,
  glide: 320,
  settle: 340,
  zoom: 360,
  reveal: 380,
  place: 420,
  expand: 440,
  pan: 500,
  blink: 550,
  beam: 1350,
  mist: 2100,
  guides: 2400,
  attention: 2600,
} as const
export const easing = {
  standard: 'ease',
  out: 'cubic-bezier(0.23, 1, 0.32, 1)',
  in: 'cubic-bezier(0.4, 0, 0.2, 1)',
  breath: 'cubic-bezier(0.22, 1, 0.36, 1)',
  spring: 'cubic-bezier(0.32, 1.48, 0.44, 1)',
} as const

/** Generate both the shell sheet and the frame's allowlist from the motion library. */
export const motionVariables = Object.fromEntries([
  ...Object.entries(duration).map(([name, ms]) => [`--nv-dur-${name}`, `${ms}ms`]),
  ...Object.entries(easing).map(([name, value]) => [`--nv-ease-${name}`, value]),
])
export const motionCSS = Object.entries(motionVariables)
  .map(([k, v]) => `${k}:${v};`)
  .join('')
export const reducedMotionCSS = Object.keys(duration)
  .map((name) => `--nv-dur-${name}:0.01ms;`)
  .join('')

/** The room, the listening shell and the desk share a live system preference. */
let preference: MediaQueryList | undefined
export function motionPreference(): MediaQueryList {
  return preference ??= window.matchMedia('(prefers-reduced-motion: reduce)')
}
