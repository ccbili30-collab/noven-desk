/**
 * 创作页、个人页与创作库基础样式
 * @module noven-shell/client/styles/pages
 */
export const PAGES_CSS = `
::view-transition-group(noven-create-composer) { animation-duration: var(--nv-dur-scene); animation-timing-function: var(--nv-ease-out); }
::view-transition-old(noven-create-composer) { animation: nv-create-composer-out var(--nv-dur-fast) var(--nv-ease-in) both; }
::view-transition-new(noven-create-composer) { animation: nv-create-composer-in var(--nv-dur-scene) var(--nv-ease-out) both; }
@keyframes nv-create-composer-out { to { opacity: 0; } }
@keyframes nv-create-composer-in { from { opacity: .45; } to { opacity: 1; } }
::view-transition-old(noven-create-intro) { animation: nv-create-intro-out var(--nv-dur-fast) var(--nv-ease-in) both; }
::view-transition-old(noven-create-paths) { animation: nv-create-paths-out var(--nv-dur-fast) var(--nv-ease-in) var(--nv-dur-lead) both; }
@keyframes nv-create-intro-out { to { opacity: 0; transform: translateY(-8px); } }
@keyframes nv-create-paths-out { to { opacity: 0; transform: translateY(8px); } }
::view-transition-old(noven-create-page) { animation: nv-sheet-drop var(--nv-dur-ui) var(--nv-ease-in) both; }
html[data-create-scene='enter']::view-transition-new(noven-create-page) { animation: nv-sheet-rise var(--nv-dur-scene) var(--nv-ease-out) both; }
html[data-create-scene='enter']::view-transition-old(noven-work) { animation: nv-desk-recede var(--nv-dur-scene) var(--nv-ease-out) both; }
html[data-create-scene='conversation']::view-transition-new(noven-work) { animation: nv-desk-focus var(--nv-dur-scene) var(--nv-ease-out) both; }
html[data-create-scene='handcraft']::view-transition-new(noven-work) { animation: nv-desk-focus var(--nv-dur-scene) var(--nv-ease-out) both; }
html[data-create-scene]::view-transition-group(noven-work), html[data-create-scene]::view-transition-group(noven-create-page), html[data-create-scene]::view-transition-old(noven-work), html[data-create-scene]::view-transition-old(noven-create-page), html[data-create-scene]::view-transition-new(noven-work), html[data-create-scene]::view-transition-new(noven-create-page), html[data-panel-handoff]::view-transition-group(noven-work), html[data-panel-handoff]::view-transition-old(noven-work), html[data-panel-handoff]::view-transition-new(noven-work) { mix-blend-mode: normal; }
@keyframes nv-sheet-rise { from { opacity: 0; transform: translateY(12px) scale(.985); } }
@keyframes nv-sheet-drop { to { opacity: 0; transform: translateY(10px) scale(.985); } }
@keyframes nv-desk-recede { to { opacity: .88; transform: scale(.99); } }
@keyframes nv-desk-focus { from { opacity: .88; transform: scale(.99); } }
@media (prefers-reduced-motion: reduce) {
::view-transition-group(noven-create-composer), ::view-transition-old(noven-create-composer), ::view-transition-new(noven-create-composer), ::view-transition-old(noven-create-intro), ::view-transition-old(noven-create-paths), ::view-transition-old(noven-create-page), ::view-transition-new(noven-create-page), ::view-transition-old(noven-work), ::view-transition-new(noven-work) { animation: none; }
}
.nv-create-page { position: relative; overflow: hidden; box-sizing: border-box; display: flex; flex-direction: column; view-transition-name: noven-create-page; background: radial-gradient(circle at 50% 26%, color-mix(in srgb, var(--nv-accent) 13%, transparent) 0%, color-mix(in srgb, var(--nv-accent) 4%, transparent) 30%, transparent 56%), var(--nv-surface); }
html[data-noven-conversation-appearance] .nv-create-page { background: transparent; }
.nv-create-topbar { display: flex; height: 48px; flex: none; align-items: center; justify-content: space-between; padding: 0 12px; position: relative; z-index: 2; }
.nv-create-ritual { position: relative; z-index: 2; width: 100%; flex: 1; min-height: 0; margin: 0 auto; padding: 0 28px 16vh; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 14px; overflow-x: hidden; overflow-y: auto; scrollbar-width: none; }
.nv-create-ritual::-webkit-scrollbar { display: none; }
.nv-create-intro { width: min(100%, 720px); max-width: 720px; text-align: center; margin: 0 auto 22px; padding-top: clamp(180px, 22vh, 232px); position: relative; }
.nv-create-art { position: absolute; left: 50%; top: -12px; transform: translateX(-50%); width: min(700px, 94%); height: clamp(210px, 26vh, 270px); background-color: color-mix(in srgb, var(--nv-primary-text) 78%, var(--nv-accent-deep)); opacity: .42; z-index: 0; pointer-events: none; user-select: none; -webkit-mask-image: var(--nv-hero-mask); mask-image: var(--nv-hero-mask); -webkit-mask-size: contain; mask-size: contain; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-position: center bottom; mask-position: center bottom; transition: opacity var(--nv-dur-ceremony) ease; }
body[data-ds-dark-theme] .nv-create-art { opacity: .48; }
.nv-create-greeting { position: relative; z-index: 1; margin: 0; font-family: "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif; font-size: clamp(24px, 2.3vw, 28px); line-height: 1.32; letter-spacing: -.015em; font-weight: 600; color: var(--nv-primary-text); text-wrap: balance; }
.nv-hero-ribbon { display: inline-flex; flex-wrap: nowrap; white-space: nowrap; justify-content: center; align-items: baseline; cursor: pointer; user-select: none; padding: 4px 12px; }
.nv-hero-ribbon-caught { cursor: default; }
.nv-hero-char { display: inline-block; will-change: transform; transform-origin: center 70%; }
@media (prefers-reduced-motion: reduce) {
.nv-hero-char { will-change: auto; }
}
.nv-create-hero { position: relative; z-index: 10; width: min(660px, 100%); min-height: 132px; margin: 0 auto; }
.nv-create-hero [data-conversation-hero-shell] { display: none; }
.nv-create-hero [data-conversation-content], .nv-create-hero [data-conversation-content][data-content-phase] [data-conversation-scroll], .nv-create-hero [data-conversation-scroll] { overflow: visible; }
html[data-noven-shell] [data-hero-workspace-row][data-has-workspace] { display: none; }
.nv-create-paths { position: relative; z-index: 1; width: min(660px, 100%); margin: 2px auto 0; display: flex; justify-content: center; align-items: center; gap: 10px; }
.nv-create-path { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 13px; border: 1px solid var(--nv-divider); border-radius: 8px; background: var(--nv-surface); color: var(--nv-secondary-text); font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; flex-shrink: 0; transition: color var(--nv-dur-micro) var(--nv-ease-out), border-color var(--nv-dur-micro) var(--nv-ease-out), background var(--nv-dur-micro) var(--nv-ease-out); }
.nv-create-path:hover { color: var(--nv-accent-deep); border-color: color-mix(in srgb, var(--nv-accent-deep) 30%, transparent); background: var(--nv-accent-soft); }
.nv-create-path-icon { display: inline-flex; align-items: center; justify-content: center; color: inherit; }
::view-transition-old(noven-handcraft-seed) { animation: nv-ide-seed-lift var(--nv-dur-ui) var(--nv-ease-out) both; }
::view-transition-group(noven-handcraft-seed) { z-index: 3; }
::view-transition-new(noven-ide-drawer) { animation: nv-ide-drawer-in var(--nv-dur-scene) var(--nv-ease-out) var(--nv-dur-stagger) both; }
::view-transition-new(noven-ide-canvas) { animation: nv-ide-canvas-in var(--nv-dur-scene) var(--nv-ease-out) calc(2 * var(--nv-dur-stagger)) both; }
::view-transition-new(noven-ide-chat) { animation: nv-ide-chat-in var(--nv-dur-scene) var(--nv-ease-out) calc(3 * var(--nv-dur-stagger)) both; }
@keyframes nv-ide-seed-lift { to { opacity: 0; transform: translateY(-16px) scale(1.03); } }
@keyframes nv-ide-drawer-in { from { opacity: 0; transform: translateX(-10px); } }
@keyframes nv-ide-canvas-in { from { opacity: 0; transform: translateY(10px) scale(.99); } }
@keyframes nv-ide-chat-in { from { opacity: 0; transform: translateY(8px); } }
@media (max-width: 760px) {
.nv-create-ritual { width: min(100% - 32px, 920px); }
.nv-create-paths { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
.nv-create-path { transition: none; }
}
.nv-editable { cursor: text; }
.nv-editable:hover { text-decoration: underline dotted var(--nv-secondary-text); text-underline-offset: 3px; }
.nv-editable-ph { color: var(--nv-secondary-text); }
.nv-editable-input { border: 0; border-bottom: 1.5px solid var(--nv-accent); outline: none; background: none; font-family: inherit; padding: 0; }
.nv-profedit { display: flex; flex-direction: column; gap: 16px; }
.nv-profedit-field { display: flex; flex-direction: column; gap: 7px; }
.nv-profedit-label { font-size: 12px; font-weight: 600; color: var(--nv-secondary-text); }
.nv-profedit-portraitrow { display: flex; align-items: center; gap: 14px; }
.nv-profedit-portrait { width: 64px; height: 64px; flex: none; border-radius: 50%; overflow: hidden; border: 0; padding: 0; background: none; cursor: pointer; }
.nv-profedit-portrait:disabled { cursor: default; }
.nv-profedit-portrait img { width: 100%; height: 100%; object-fit: cover; display: block; }
.nv-profedit-portraitacts { display: flex; gap: 8px; }
.nv-profedit-input { border: 0.5px solid var(--nv-divider); border-radius: 9px; padding: 8px 12px; font-size: 13px; font-family: inherit; outline: none; background: var(--nv-surface); color: var(--nv-primary-text); }
.nv-profedit-input:focus { border-color: var(--nv-accent); }
.nv-profedit-area { resize: none; line-height: 1.6; }
`
