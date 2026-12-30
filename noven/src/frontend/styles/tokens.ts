import { deskPaper, nightPaper } from '../../controls/styles/desk-paper.ts'
import { workLightCSS } from './work-light.ts'
/**
 * 字体、诺文唯一明暗总色表（:root / dark-theme）与交互原语（ui/interact.tsx）
 * @module noven-shell/client/styles/tokens
 */
import { motionCSS as MOTION_TOKENS, reducedMotionCSS } from '../../controls/motion/timing.ts'
import palette from '../palettes.json' with { type: 'json' }
import { asset } from '../art.ts'

const FONT_SANS = '--nv-font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;--nv-font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif;'
// Fixed media inks must keep their contrast over images in either appearance.
// The first participant always takes the user's selected accent.
const MEDIA_TOKENS=`
  --nv-photo-paper:var(--dsw-static-neutral-bluish-00);
  --nv-photo-shade:#0f172a;
  --nv-photo-ink:var(--dsw-static-neutral-1000);
  --nv-grid-tint:rgba(24,34,58,.032);
  --nv-paper-glint:rgba(255,255,255,.72);
  --nv-peer-blue:#0ea5e9;
  --nv-peer-violet:#8b5cf6;
  --nv-peer-orange:#f97316;
  --nv-peer-pink:#ec4899;
  --nv-peer-gold:#eab308;
`
const SPACING = '--nv-radius-sm:8px;--nv-radius-md:12px;--nv-radius-lg:20px;'
  + '--nv-space-1:4px;--nv-space-2:8px;--nv-space-3:12px;--nv-space-4:16px;--nv-space-5:24px;--nv-space-6:32px;'

/** Type, spacing, radius, shadow, and motion tokens shared by every surface. */
// The sandbox document cannot read host custom properties; shadows derive from
// CanvasText, which follows the color-scheme themeCss declares on this :root.
const SHADOWS = '--nv-shadow-1:0 1px 4px color-mix(in srgb, CanvasText 7%, transparent);--nv-shadow-2:0 8px 30px color-mix(in srgb, CanvasText 12%, transparent);'
export const SURFACE_TOKENS = FONT_SANS + MOTION_TOKENS + SPACING + SHADOWS
  + '--nv-dur-short:var(--nv-dur-ui);'
  + '--nv-scrollbar-width:5px;--nv-scrollbar-thumb-border:0px;--nv-scrollbar-track-margin:0px;'

const SIGNALS = '--nv-danger:var(--dsw-alias-state-error-primary, #D64545);--nv-warn:var(--dsw-alias-state-warn-label, #B45309);'
const LIGHT_SURFACE = `--nv-canvas: #FFFFFF; --nv-desk: color-mix(in srgb, var(--nv-pane) 70%, var(--nv-divider)); --nv-pane: #F5F6F8; --nv-surface: #FFFFFF; --nv-divider: #ECEEEF; --nv-tree-line: color-mix(in srgb, var(--nv-secondary-text) 46%, var(--nv-surface)); --nv-hover: rgba(15, 23, 42, 0.04); --nv-badge-dark: rgba(15, 23, 42, 0.72); --nv-inverse-surface: #111827; --nv-inverse-text: #FFFFFF; --nv-primary-text: #111827; --nv-secondary-text: #64748B; --nv-custom-accent: ${palette.defaultMintHex}; --nv-accent: var(--nv-custom-accent); --nv-accent-deep: #0B8A7E; --nv-accent-soft: color-mix(in srgb, var(--nv-accent) 11%, var(--nv-surface)); --nv-select: var(--nv-accent-deep);`
/* 项目页的浅色与深色微点纸面。 */
const LIGHT_SCENE_PAPERS = '--nv-bg-hall-color: #F8F9F8;'
  + ' --nv-rice-paper: #faf8f2; --nv-ink: #172f2d; --nv-jade: #196553;'
  + ' --nv-bg-hall-image: radial-gradient(circle, rgba(28, 33, 30, 0.085) 0.85px, transparent 1px);'
  + ' --nv-bg-hall-size: 28px 28px;'
  + ' --nv-bg-hall-pos: 14px 14px;'
const DARK_SCENE_PAPERS = '--nv-bg-hall-color: var(--nv-desk);'
  + ' --nv-rice-paper: #132523; --nv-ink: #f5f2e8; --nv-jade: #9edec6;'
  + ` --nv-bg-hall-image: ${nightPaper};`

/** Self-contained theme documents carry the same palette and font as the desktop. */
export const THEME_CARD_TOKENS = `:root {
  ${SURFACE_TOKENS} ${LIGHT_SURFACE} ${SIGNALS}
  --sf:var(--nv-surface); --well:var(--nv-pane); --t1:var(--nv-primary-text); --t2:var(--nv-secondary-text);
  --line:color-mix(in srgb,var(--t2) 20%,var(--sf)); --t3:color-mix(in srgb,var(--t2) 88%,var(--sf));
  --mint:var(--nv-accent); --mint-d:color-mix(in srgb,var(--nv-accent-deep) 70%,var(--t1));
  --mint-s:var(--nv-accent-soft); --sans:var(--nv-font-sans);
  --caution:color-mix(in srgb,var(--nv-danger) 7%,var(--sf)); --warm:color-mix(in srgb,var(--nv-warn) 8%,var(--sf));
  --ghost:color-mix(in srgb,var(--mint-d) 11%,var(--well)); --quote:"Kaiti SC","STKaiti","Songti SC",serif;
}`

export const TOKENS_CSS = `
${workLightCSS}
:root { --nv-on-accent: #fff; --nv-create-fill: var(--nv-accent); --nv-create-ink: var(--nv-on-accent); --nv-folder-ink: var(--nv-accent); }
@font-face { font-family: 'Source Han Sans SC'; src: url('${asset('source-han-sans-650.woff2')}') format('woff2'); font-weight: 650; font-style: normal; font-display: swap; }
@font-face { font-family: 'LXGW WenKai Quote'; src: url('${asset('wenkai-quote.woff2')}') format('woff2'); font-weight: 400; font-style: normal; font-display: swap; }
:root { ${SHADOWS} ${SPACING} ${LIGHT_SURFACE} ${LIGHT_SCENE_PAPERS} ${FONT_SANS} --nv-font-display: "Source Han Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; --nv-font-quote: "LXGW WenKai Quote", "LXGW WenKai", "Kaiti SC", serif; --nv-font-serif: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", "NSimSun", Georgia, "Times New Roman", serif; --nv-serif: var(--nv-font-serif); --nv-font-kai: "LXGW WenKai", "Kaiti SC", "STKaiti", "BiauKai", "KaiTi", "FangSong", serif; --nv-font-reading: var(--nv-font-sans); --nv-reading-size: 15px; --nv-reading-leading: 1.74; --nv-reading-tracking: 0.01em; --nv-radius: 12px; --nv-radius-xl: 18px; --nv-shadow-sticker: 0 1px 2px color-mix(in srgb, var(--nv-primary-text) 3%, transparent), 0 8px 22px color-mix(in srgb, var(--nv-primary-text) 4%, transparent); --nv-shadow-lift: 0 14px 36px color-mix(in srgb, var(--nv-primary-text) 13%, transparent), 0 24px 52px color-mix(in srgb, var(--nv-primary-text) 9%, transparent); --nv-shadow-pill: 0 2px 10px color-mix(in srgb, var(--nv-primary-text) 7%, transparent), 0 1px 2px color-mix(in srgb, var(--nv-primary-text) 4%, transparent); --nv-measure-read: 800px; --nv-viewport-h: clamp(320px, 54vh, 560px); ${SIGNALS} --nv-danger-soft: color-mix(in srgb, var(--nv-danger) 10%, transparent); --nv-danger-line: color-mix(in srgb, var(--nv-danger) 40%, transparent);  --nv-warn-soft: color-mix(in srgb, var(--nv-warn) 14%, transparent); --nv-studio: var(--nv-accent-deep); --nv-studio-soft: color-mix(in srgb, var(--nv-accent) 10%, var(--nv-surface)); --nv-studio-tint: color-mix(in srgb, var(--nv-accent) 18%, transparent); --nv-studio-line: color-mix(in srgb, var(--nv-accent) 34%, var(--nv-divider)); ${MOTION_TOKENS} --nv-frame-mode-duration: var(--nv-dur-scene); --nv-frame-mode-easing: var(--nv-ease-out); }
body { ${MEDIA_TOKENS} --nv-accent-ink: color-mix(in srgb, var(--nv-accent-deep) 50%, var(--nv-primary-text)); color-scheme: light; --dsw-alias-state-business-primary: var(--nv-accent-deep) !important; --dsw-alias-state-business-tertiary: var(--nv-accent-soft) !important; --dsw-alias-button-info-fill: var(--nv-accent-deep) !important; --dsw-alias-button-info-hover: var(--nv-accent) !important; --dsw-alias-link: var(--nv-accent-deep) !important; --dsw-specific-sidebar-nav-item-active-accent: var(--nv-accent-soft) !important; --dsw-specific-bubble: var(--nv-accent-soft) !important; --dsw-specific-bubble-highlight: color-mix(in srgb, var(--nv-accent) 22%, transparent) !important; --dsw-specific-menu: var(--nv-surface) !important; --dsw-menu-surface-fill: var(--nv-surface) !important; --dsw-menu-backdrop-filter: none !important; }
/* 晴日白纸与薄荷反光只用于默认浅色，保留用户的自定外观。 */
html:not([data-noven-style]):not([data-noven-accent]) body:not([data-ds-dark-theme]) {
 --nv-accent-ink:${palette.defaultMintInkHex};
 --nv-accent-soft:${palette.defaultMintSoftHex}; --nv-select:var(--nv-accent-ink);
 --nv-primary-text:#314153; --nv-secondary-text:#677888; --nv-ink:var(--nv-primary-text);
 --nv-on-accent:#fff; --nv-reflection-filter:url("#nv-sun-on-water");
 --nv-font-display:var(--nv-font-sans);
 --nv-surface:#fff; --nv-canvas:var(--nv-surface);
 --nv-pane:#f6fafa; --nv-divider:#e3edf1;
 --nv-desk:#fcfefe; --nv-bg-hall-color:var(--nv-desk);
 --nv-sunlight:radial-gradient(ellipse 95% 75% at 83% 100%,color-mix(in srgb,var(--nv-accent) 4%,transparent),transparent);
 ${Object.entries(deskPaper).map(([key,value])=>`${key}:${value};`).join("\n ")}
 --nv-hover: color-mix(in srgb,var(--nv-accent) 7%,transparent);
 --nv-tree-line:color-mix(in srgb,var(--nv-secondary-text) 28%,var(--nv-surface));
 --nv-refraction:url("${asset('tide.png')}");
 --nv-shadow-lift:-4px 8px 32px color-mix(in srgb,var(--nv-primary-text) 7%,transparent);
 --nv-spark: inset 0 1px 1px color-mix(in srgb,var(--nv-surface) 70%,transparent),inset 0 -1px 1px color-mix(in srgb,var(--nv-accent-deep) 25%,transparent);

 --nv-room-light:linear-gradient(37deg,var(--nv-accent) 1%,transparent 80%),var(--nv-refraction);
 --nv-room-shadow:var(--nv-spark),-3px 13px 19px -12px color-mix(in srgb,var(--nv-accent) 56%,transparent);
 --nv-focus-line:color-mix(in srgb,var(--nv-accent) 55%,var(--nv-surface));
 --nv-focus-halo:0 0 0 3px var(--nv-hover);
 --nv-side-paper:var(--nv-surface);
 --nv-create-fill:#0D9488;
 --nv-create-ink:var(--nv-on-accent);
 --nv-folder-ink:var(--nv-accent-deep);
}
html[data-noven-style="warm-paper"] body:not([data-ds-dark-theme]) {
 --nv-surface: #FAF7F0;
 --nv-canvas: #FCF9F2;
 --nv-desk: #F4EFE4;
 --nv-pane: #F4EFE6;
 --nv-bg-hall-color: var(--nv-desk);
 --nv-divider: #E6DFD1;
 --nv-primary-text: #2C2722;
 --nv-secondary-text: #6B645B;
 --nv-ink: var(--nv-primary-text);
 --nv-accent-deep: #0A8478;
 --nv-accent-ink: #0B6B61;
 --nv-select: var(--nv-accent-deep);
 --nv-create-fill: #0D9488;
 --nv-create-ink: #FFFFFF;
 --nv-side-paper: var(--nv-surface);
 --nv-folder-ink: var(--nv-accent-deep);
 --dsw-alias-bg-base: var(--nv-canvas) !important;
 --dsw-alias-bg-layer-1: var(--nv-surface) !important;
 --dsw-alias-bg-layer-2: var(--nv-pane) !important;
 --dsw-alias-bg-module-platform: var(--nv-pane) !important;
}
html[data-noven-accent="custom"] { --nv-accent: var(--nv-custom-accent); --nv-accent-deep: color-mix(in srgb, var(--nv-custom-accent) 78%, black); --nv-accent-soft: color-mix(in srgb, var(--nv-custom-accent) 12%, white); --nv-select: var(--nv-accent-deep); }
html[data-noven-accent="custom"] body[data-ds-dark-theme] { --nv-accent: color-mix(in srgb, var(--nv-custom-accent) 76%, white); --nv-accent-deep: color-mix(in srgb, var(--nv-custom-accent) 60%, white); --nv-accent-soft: color-mix(in srgb, var(--nv-accent) 15%, var(--nv-surface)); --nv-select: var(--nv-accent); }
html[data-noven-font="sans"] { --nv-font-reading: var(--nv-font-sans); }
html[data-noven-font="serif"] { --nv-font-reading: var(--nv-font-serif); }
html[data-noven-font="kai"] { --nv-font-reading: var(--nv-font-kai); }
html[data-noven-size="sm"] { --nv-reading-size: 14px; }
html[data-noven-size="md"] { --nv-reading-size: 15px; }
html[data-noven-size="lg"] { --nv-reading-size: 16.5px; }
html[data-noven-shell] { --dsw-font-markdown-base: 400 var(--nv-reading-size) / var(--nv-reading-leading) var(--nv-font-reading); }
html[data-noven-shell] [data-conversation-root] [class*="markdown"], html[data-noven-shell] .nv-doc p { font-family: var(--nv-font-reading); font-size: var(--nv-reading-size); line-height: var(--nv-reading-leading); letter-spacing: var(--nv-reading-tracking); }
body[data-ds-dark-theme] { color-scheme: dark; ${DARK_SCENE_PAPERS} --nv-canvas: var(--dsw-alias-bg-layer-2); --nv-desk: var(--dsw-alias-bg-base); --nv-pane: var(--dsw-alias-bg-layer-2); --nv-surface: var(--dsw-alias-bg-layer-1); --nv-divider: var(--dsw-alias-border-l1); --nv-tree-line: color-mix(in srgb, var(--nv-secondary-text) 52%, var(--nv-surface)); --nv-primary-text: var(--dsw-alias-label-primary); --nv-secondary-text: var(--dsw-alias-label-secondary); --nv-hover: var(--dsw-alias-interactive-bg-hover); --nv-inverse-surface: var(--dsw-alias-brand-primary); --nv-inverse-text: var(--dsw-alias-label-primary-foreground); --nv-accent: color-mix(in srgb, var(--nv-custom-accent) 82%, white); --nv-accent-deep: var(--nv-accent); --nv-accent-soft: color-mix(in srgb, var(--nv-accent) 15%, var(--nv-surface)); --nv-on-accent: #fff; --nv-create-fill: var(--nv-accent); --nv-create-ink: var(--nv-on-accent); --nv-folder-ink: var(--nv-accent); --nv-select: var(--nv-accent); --nv-danger: var(--dsw-alias-state-error-primary); --nv-danger-soft: color-mix(in srgb, var(--nv-danger) 16%, transparent); --nv-danger-line: color-mix(in srgb, var(--nv-danger) 48%, transparent); --nv-warn: var(--dsw-alias-state-warn-secondary); --nv-warn-soft: color-mix(in srgb, var(--nv-warn) 18%, transparent); --dsw-alias-state-business-primary: var(--nv-accent) !important; --dsw-alias-state-business-tertiary: var(--nv-accent-soft) !important; --dsw-alias-button-info-fill: var(--nv-accent) !important; --dsw-alias-button-info-hover: color-mix(in srgb, var(--nv-accent) 85%, white) !important; --dsw-alias-link: var(--nv-accent) !important; --dsw-specific-sidebar-nav-item-active-accent: var(--nv-accent-soft) !important; --dsw-specific-bubble: var(--nv-accent-soft) !important; --dsw-specific-bubble-highlight: color-mix(in srgb, var(--nv-accent) 28%, transparent) !important; --dsw-specific-menu: var(--nv-surface) !important; --dsw-menu-surface-fill: var(--nv-surface) !important; --dsw-menu-backdrop-filter: none !important; }
/* Only interface paints change. Applying a filter on a pane would alter the work inside it. */
html[data-noven-soften] body:not([data-ds-dark-theme]) {
 --nv-accent:color-mix(in srgb,var(--nv-custom-accent) 68%,var(--nv-secondary-text));
 --nv-accent-deep:color-mix(in srgb,#0B8A7E 80%,var(--nv-secondary-text));
 --nv-create-fill:color-mix(in srgb,#0D9488 82%,var(--nv-secondary-text));
 --nv-accent-soft:color-mix(in srgb,var(--nv-accent) 9%,var(--nv-surface));
 --nv-accent-ink:var(--nv-primary-text);
 --nv-on-accent:#fff;
 --nv-light-glow:.42;
}
html[data-noven-soften] body[data-ds-dark-theme],
html[data-noven-soften][data-noven-accent="custom"] body[data-ds-dark-theme] {
 --nv-accent:color-mix(in srgb,var(--nv-custom-accent) 64%,var(--nv-surface));
 --nv-accent-deep:var(--nv-accent);
 --nv-accent-soft:color-mix(in srgb,var(--nv-accent) 14%,var(--nv-surface));
 --nv-accent-ink:var(--nv-primary-text);
 --nv-on-accent:#fff;
 --nv-light-glow:.42;
}
[data-step-process-icon] { color: var(--nv-accent-deep) !important; }
body[data-ds-dark-theme] [data-step-process-icon] { color: var(--nv-accent) !important; }
.nv-armed { color: var(--nv-danger); font-weight: 500; display: inline-block; animation: nv-armed-in var(--nv-dur-micro) var(--nv-ease-out); }
@keyframes nv-armed-in { from { opacity: 0.4; transform: translateX(-3px); } to { opacity: 1; transform: none; } }
html[data-noven-shell] [data-noven-assistant-answer] { animation: nv-answer-grow var(--nv-dur-scene) var(--nv-ease-breath) both; }
@keyframes nv-answer-grow { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
:root { ${reducedMotionCSS} }
html[data-noven-shell] *, html[data-noven-shell] *::before, html[data-noven-shell] *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
.nv-undo-host, .nv-veil-host { display: contents; }
.nv-undo { box-sizing:border-box;max-width:min(540px,calc(100vw - 32px));position: fixed; left: 50%; bottom: 28px; z-index: 1001; display: flex; align-items: center; gap: 14px; padding: 9px 10px 9px 16px; border-radius: 999px; background: color-mix(in srgb, var(--nv-inverse-surface) 92%, transparent); color: var(--nv-inverse-text); font-size: 12.5px; box-shadow: 0 10px 30px var(--dsw-alias-bg-mask-1); transform: translateX(-50%); animation: nv-undo-in var(--nv-dur-ui) var(--nv-ease-out); }
body:has([role="dialog"][aria-modal="true"]) .nv-undo-host .nv-undo:has(.nv-undo-text[aria-label]) {visibility:hidden;}
body:has(.nv-sp-host .nv-layout-notice) .nv-undo {bottom:auto;top:calc(var(--nv-bar-height) + var(--nv-tool-edge));}
@supports (position-anchor: --noven-view) {
  .nv-workspace {anchor-name:--noven-view}
  .nv-undo-host .nv-undo {position-anchor:--noven-view; left:anchor(center,50%);max-width:min(540px,calc(anchor-size(width,100vw) - 24px));bottom:calc(var(--nv-bar-height,48px) + 32px);border-radius:var(--nv-radius-lg,16px)}
}
.nv-undo-text { max-height:25vh; overflow:auto; min-width: 0; overflow-wrap: anywhere; }
.nv-undo[data-leaving] { animation: nv-undo-out var(--nv-dur-fast) var(--nv-ease-in) forwards; }
@keyframes nv-undo-in { from { opacity: 0; transform: translate(-50%, 8px); } to { opacity: 1; transform: translate(-50%, 0); } }
@keyframes nv-undo-out { to { opacity: 0; transform: translate(-50%, 6px); } }
.nv-undo-text:has(svg) {display:flex; align-items:center; gap:var(--nv-corner-tool);}
.nv-undo-text svg {flex:none;}
.nv-undo-text > span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.nv-undo .nv-undo-undo { background: color-mix(in srgb, var(--nv-inverse-text) 10%, transparent); color: var(--nv-accent); }
.nv-undo .nv-undo-undo:hover:enabled { background: color-mix(in srgb, var(--nv-inverse-text) 20%, transparent); color:var(--nv-accent); }
@media (prefers-reduced-motion: reduce) {
.nv-armed, .nv-undo { animation: none !important; }
}
.nv-page { height: 100%; min-height: 0; overflow-y: auto; background: var(--nv-surface); color: var(--nv-primary-text); font-size: 13px; animation: nv-page-in var(--nv-dur-scene) var(--nv-ease-out); }
@keyframes nv-page-in { from { opacity: 0; transform: translateY(10px) scale(0.992); } to { opacity: 1; transform: translateY(0) scale(1); } }
.nv-ghost { z-index: 60; }
.nv-ghost * { animation: none !important; }
.nv-ghost-out { opacity: 0; transform: translateY(-6px); transition: opacity var(--nv-dur-scene) var(--nv-ease-out), transform var(--nv-dur-scene) var(--nv-ease-out); }
.nv-inner { max-width: 1080px; margin: 0 auto; padding: 26px 32px 56px; display: flex; flex-direction: column; gap: 18px; }
html[data-noven-shell] [data-shortcut-modal='settings'] { background: var(--nv-pane) !important; border: .5px solid var(--nv-divider); }
html[data-noven-shell] [data-shortcut-modal='settings'] > nav { background: var(--nv-surface); border-right: .5px solid var(--nv-divider); padding: 20px 12px 16px; }
html[data-noven-shell] [data-shortcut-modal='settings'] > nav button { height: 38px; border-radius: 10px; outline: none !important; box-shadow: none; color: var(--nv-primary-text); white-space: nowrap; transition: background var(--nv-dur-micro) var(--nv-ease-out), color var(--nv-dur-micro) var(--nv-ease-out), transform var(--nv-dur-micro) var(--nv-ease-out); }
html[data-noven-shell] [data-shortcut-modal='settings'] > nav button:active { transform: scale(.97); }
html[data-noven-shell] [data-shortcut-modal='settings'] > nav button:hover { background: var(--nv-hover); }
html[data-noven-shell] [data-shortcut-modal='settings'] > nav button[aria-current='true'] { background: transparent !important; color: var(--nv-accent-deep) !important; font-weight: 600; outline: none !important; box-shadow: none !important; }
html[data-noven-shell] [data-shortcut-modal='settings'] > nav button:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--nv-accent) 36%, transparent) !important; }
html[data-noven-shell] [data-shortcut-modal='settings'] [data-slot='settings.general.item'] { display: flex; flex-direction: column; padding: 4px 16px; border-radius: 14px; background: var(--nv-surface); border: .5px solid var(--nv-divider); }
html[data-noven-shell] [data-product-frame] { border-radius: 0; }
html[data-noven-shell]:not(:is([data-platform='darwin'], [data-chrome-platform='darwin'])) [data-product-frame], html[data-noven-shell][data-noven-shell-appearance] [data-product-frame] { background-color: var(--noven-shell-background-color, var(--dsw-specific-sidebar-fill)); }
html[data-noven-shell]:not(:is([data-platform='darwin'], [data-chrome-platform='darwin'])) [data-product-frame] :is([data-sidebar-col], [data-work][data-mode-scene]) { background-color: transparent; background-image: none; box-shadow: none; backdrop-filter: none; }
html[data-noven-shell] [data-product-frame] :is([data-work], [data-center-col], [data-rightbar-col], [data-sidebar-right-canvas-host], [data-sidebar-right-canvas], [data-sidebar-right-panel], .nv-canvas) { background-color: transparent; border: 0; }
html[data-noven-shell] [data-product-frame] [data-sidebar-col] { border: 0; }
html[data-noven-shell]:is([data-platform='darwin'], [data-chrome-platform='darwin']):not([data-noven-shell-appearance]) [data-product-frame] { background-color: var(--nv-window-material-tint); }
html[data-noven-shell] [data-product-frame] .nv-leaf { background-color: var(--nv-surface); }
html[data-noven-shell] [data-product-frame] [data-conversation-root] { background-color: var(--noven-conversation-background-color, var(--nv-surface)); }
html[data-noven-shell] [data-product-frame] [data-conversation-root] header { border-bottom-color: transparent; }
html[data-noven-shell] [data-product-frame] :is([data-conversation-root], .nv-create-page) { box-sizing: border-box; overflow: hidden; margin: var(--nv-product-content-inset, 4px) 0 var(--nv-product-content-inset, 4px) var(--nv-product-content-inset, 4px); width: calc(100% - var(--nv-product-content-inset, 4px)); height: calc(100% - var(--nv-product-content-inset, 4px) * 2); border: .5px solid var(--nv-divider); border-radius: 12px; }
html[data-noven-shell] [data-product-frame] [data-unit-side='left'] :is([data-conversation-root], .nv-create-page) { margin-left: 0; margin-right: var(--nv-product-content-inset, 4px); }
html[data-noven-shell] [data-product-frame] .nv-canvas:not([data-canvas-fullscreen]) { box-sizing: border-box; overflow: hidden; margin: 0 var(--nv-product-content-inset, 4px) var(--nv-product-content-inset, 4px) 0; width: calc(100% - var(--nv-product-content-inset, 4px)); height: calc(100% - var(--nv-product-content-inset, 4px)); border: 0; border-radius: 12px; }
html[data-noven-shell] [data-product-frame] [data-unit-side='left'] .nv-canvas:not([data-canvas-fullscreen]) { margin-left: var(--nv-product-content-inset, 4px); margin-right: 0; }
html[data-noven-shell] [data-product-frame] .nv-canvas[data-canvas-fullscreen] { border: 0; border-radius: 0; }
html[data-noven-shell][data-noven-conversation-image] [data-product-frame] [data-conversation-root] [data-composer-seat] { background: transparent; }
.nv-leaf { box-sizing: border-box; overflow: hidden; border: 0; border-radius: 0; }
html[data-noven-assistant-avatar] [data-noven-assistant-answer] { position: relative; padding-left: 38px; }
html[data-noven-assistant-avatar] [data-noven-assistant-answer]::before { content: ''; position: absolute; left: 0; top: 2px; width: 28px; height: 28px; border-radius: 50%; background: var(--noven-assistant-avatar-image) center / cover no-repeat, var(--nv-surface); box-shadow: 0 0 0 1px var(--nv-divider); }
html[data-noven-shell] [data-product-frame] :is(.nv-leaf, [data-conversation-root]) { border-radius: var(--nv-radius, 12px); border: .5px solid var(--nv-divider); overflow: hidden; }
html[data-noven-shell][data-noven-conversation-image] [data-product-frame] [data-conversation-root] { border-color: var(--nv-divider); }
html[data-noven-shell]:is([data-platform='darwin'], [data-chrome-platform='darwin']) * { scrollbar-width: none; }
html[data-noven-shell]:is([data-platform='darwin'], [data-chrome-platform='darwin']) *::-webkit-scrollbar { width: 0; height: 0; }
html[data-noven-shell]:not(:is([data-platform='darwin'], [data-chrome-platform='darwin'])) *::-webkit-scrollbar { width: 6px; height: 6px; }
html[data-noven-shell]:not(:is([data-platform='darwin'], [data-chrome-platform='darwin'])) *::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--nv-scrollbar-thumb, var(--nv-divider)); }
.nv-scroll-cue-host { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; }
.nv-scroll-cue { position: fixed; width: 2px; border-radius: 999px; opacity: 0; transition: opacity .5s ease; }
.nv-scroll-cue[data-on] { opacity: 1; transition-duration: .08s; }
html[data-noven-crossing], html[data-noven-crossing] body { background: var(--dsw-static-neutral-bluish-1000); }
html[data-noven-crossing]::view-transition-group(*), html[data-noven-crossing]::view-transition-old(*), html[data-noven-crossing]::view-transition-new(*) { animation-duration: 1ms !important; }
.nv-crossing-press { transform-origin: 50% 42%; transition: opacity var(--nv-dur-fast) var(--nv-ease-in), transform var(--nv-dur-fast) var(--nv-ease-in); }
html[data-noven-crossing='open'] .nv-crossing-press, html[data-noven-crossing='film'] .nv-crossing-press { opacity: 0; transform: scale(.975) translateY(6px); }
html[data-noven-crossing='close'] .nv-crossing-press { opacity: 1; transform: none; transition: opacity var(--nv-dur-ui) var(--nv-ease-out), transform var(--nv-dur-scene) var(--nv-ease-out); }
.nv-entrance { position: fixed; inset: 0; z-index: 2147483001; background: var(--dsw-static-neutral-bluish-1000); opacity: 0; transition: opacity 180ms linear 110ms; cursor: pointer; }
.nv-entrance[data-visible] { opacity: 1; }
.nv-entrance[data-fading] { opacity: 0; transition: opacity 260ms linear; }
.nv-entrance::after { content: ''; position: absolute; inset: 0; background: var(--dsw-static-neutral-bluish-1000); opacity: 0; transition: opacity 120ms linear; pointer-events: none; }
.nv-entrance[data-black]::after { opacity: 1; }
.nv-entrance video { display: block; width: 100%; height: 100%; object-fit: cover; }
.nv-appearance { display: flex; flex-direction: column; width: 100%; max-width: 720px; max-height: calc(100vh - 96px); overflow-y: auto; color: var(--dsw-alias-label-primary); }
.nv-mset-section { display: flex; flex-direction: column; gap: 8px; padding: 12px 0 4px; }
.nv-mset-caption { font-size: 12px; font-weight: 500; color: var(--nv-secondary-text); padding: 0 2px; }
.nv-mset-card { display: flex; flex-direction: column; padding: 4px 16px; border-radius: 14px; background: var(--nv-surface); border: .5px solid var(--nv-divider); }
.nv-mset-card--form { padding: 14px 18px 16px; }
.nv-ap-select { min-width: 128px; max-width: 220px; height: 36px; padding: 0 12px; border: 0; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-primary); font: inherit; font-size: 14px; line-height: 22px; cursor: pointer; }
.nv-ap-select:hover { background: var(--dsw-alias-interactive-bg-hover); }
@media (max-width: 560px) { .nv-ap-select { max-width: 100%; } }
.nv-mset-field { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 48px; padding: 8px 0; border-bottom: .5px solid var(--nv-divider); }
.nv-mset-field:last-child { border-bottom: 0; }
.nv-mset-label { font-size: 14px; color: var(--nv-primary-text); flex: 1; min-width: 0; }
.nv-mset-row-text { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 3px; }
.nv-mset-sub { font-size: 12px; line-height: 1.5; color: var(--nv-secondary-text); }
:where(.nv-appearance, .nv-wg) :where(input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file']):not([type='color']), textarea, select):not([class*='dsw-']) { color: var(--nv-primary-text); font-family: inherit; }
`

/**
 * Express light sampled from artwork in the same color space as the theme.
 * @param red - Sampled red intensity.
 * @param green - Sampled green intensity.
 * @param blue - Sampled blue intensity.
 * @returns A CSS color bounded to the displayable range.
 */
export function sampledColor(red: number, green: number, blue: number): string {
  const channels = [red, green, blue].map(value => Math.round(Math.max(0, Math.min(value, 255))))
  return 'rgb(' + channels.join(' ') + ')'
}
