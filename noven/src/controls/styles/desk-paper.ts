/** 本机和远程画布同用一张底纸。颜色由各自的主题提供，纸面不依赖文件或网络。 */
export const deskPaper = {
  '--nv-window-light': `linear-gradient(124deg,
   transparent 13%,rgba(255,255,255,.86) 17% 32%,transparent 36% 39%,
   rgba(255,255,255,.91) 43% 61%,transparent 65% 69%,
   rgba(255,255,255,.82) 73% 88%,transparent 92%)`,
  '--nv-bg-hall-image': `radial-gradient(circle,color-mix(in srgb,var(--nv-secondary-text) 15%,transparent) .85px,transparent 1px),
 var(--nv-window-light),
 linear-gradient(168deg,rgba(255,255,255,.38) 0% 26%,transparent 31% 64%,rgba(255,255,255,.46) 69%),
 linear-gradient(145deg,#f3fafb,#e8f8f5 54%,#f1fbfc)`,
  '--nv-bg-hall-size': `24px 24px,100vw 100vh,100vw 100vh,100vw 100vh`,
  '--nv-bg-hall-pos': `12px 12px,center top,center top,center top`,
  '--nv-shadow-sticker': `0 0 0 .65px color-mix(in srgb,var(--nv-secondary-text) 7%,transparent), -1px 2px 4px color-mix(in srgb,var(--nv-ink) 3%,transparent), -4px 9px 17px -6px color-mix(in srgb,var(--nv-ink) 7%,transparent)`,
} as const

export const nightPaper = 'radial-gradient(circle, rgba(255, 255, 255, 0.065) 0.85px, transparent 1px)'
