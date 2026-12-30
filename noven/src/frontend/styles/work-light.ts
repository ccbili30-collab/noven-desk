/**
 * [设计意图] 贴纸、原稿和原件行只用一束薄荷光。阅读静亮，写入流动，落笔后还原纸面。
 * 只画轮廓，不改变元素定位、原文清晰度、选中态或可点击范围。
 */
export const workLightCSS = `
.nv-assistant-cursor {
  position:absolute;top:0;left:0;width:16px;height:16px;z-index:80;
  pointer-events:none!important;user-select:none;color:var(--nv-accent);border-color:var(--nv-surface);
  filter:drop-shadow(0 1px 1px color-mix(in srgb,var(--nv-accent-ink) 32%,transparent));
}
.nv-assistant-cursor > canvas {position:absolute;pointer-events:none;max-width:none;}
.nv-assistant-cursor > canvas[hidden] {display:none;}
.nv-work-finish {
  position:absolute;inset:0;z-index:12;overflow:hidden;border-radius:inherit;pointer-events:none!important;
  opacity:0;box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--nv-accent) 74%,transparent),
    inset 0 0 18px color-mix(in srgb,var(--nv-accent) 21%,transparent);
}
.nv-work-finish[data-finish=trial] {box-shadow:none;}
.nv-work-finish > span {
  position:absolute;inset:-15%;pointer-events:none;opacity:0;
  background:linear-gradient(114deg,transparent 36%,color-mix(in srgb,var(--nv-accent) 13%,transparent) 45%,
    color-mix(in srgb,var(--nv-surface) 62%,transparent) 49%,transparent 53%,
    color-mix(in srgb,var(--nv-surface) 31%,transparent) 55%,transparent 62%);
}
.nv-work-presence {
  position:fixed;inset:0;z-index:80;overflow:hidden;pointer-events:none!important;
  user-select:none;-webkit-app-region:no-drag;
}
.nv-work-presence .nv-work-whisper {
  position:absolute;display:flex;align-items:start;gap:var(--nv-space-1);box-sizing:border-box;
  width:max-content;padding:var(--nv-space-2);pointer-events:auto;font-family:inherit;text-align:start;
  color:var(--nv-primary-text);background:var(--nv-surface);border-radius:var(--nv-radius-lg);
  border:1px solid color-mix(in srgb,var(--nv-accent) 38%,var(--nv-surface));
  box-shadow:var(--nv-shadow-sticker),var(--nv-shadow-lift);
}
.nv-work-whisper[data-drag=true]{opacity:.82;cursor:grabbing;}
.nv-work-whisper[data-point]:not([data-point=""])::before{
  content:"";position:absolute;width:12px;height:12px;background:inherit;
  border:inherit;border-right:0;border-bottom:0;transform:rotate(45deg);top:-7px;
  left:min(calc(100% - 28px),var(--tip));pointer-events:none;
}
.nv-work-whisper[data-point=below]::before{top:auto!important;bottom:-7px;transform:rotate(225deg)!important;}
.nv-work-whisper[data-align=center]{translate:-50% 0;}
.nv-work-whisper[data-align=center][data-point]:not([data-point=""])::before{left:calc(50% - 7px);}
.nv-work-whisper[data-align=right]::before{left:auto!important;right:min(calc(100% - 28px),var(--tip));}
.nv-work-words {
  font-size:15px;font-weight:450;line-height:1.62;white-space:pre-wrap;overflow-wrap:anywhere;
  padding:2px var(--nv-space-2);box-sizing:border-box;max-height:var(--read-height);min-width:0;
  overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;cursor:text;user-select:text;
}
.nv-work-words:focus-visible {outline:2px solid var(--nv-accent);border-radius:var(--nv-radius-sm);}
.nv-work-tools{display:flex;align-items:center;flex:none;}
.nv-work-tools .nv-action{color:var(--nv-accent-ink);}
.nv-work-tools .nv-action[hidden]{display:none;}
.nv-work-tools [data-action=note]{cursor:grab;touch-action:none;}
.nv-work-tools [data-action=note]:disabled{visibility:hidden;}
.nv-work-whisper[data-writing=true] .nv-work-words::after{
  content:"";display:inline-block;width:7px;height:7px;vertical-align:middle;
  background:var(--nv-accent);border-radius:50%;margin-left:4px;
}
.nv-work-whisper[data-clipped=true] .nv-work-words::after{content:"…";color:var(--nv-accent-ink);}
:is(.capsule,.hall-title,#folder-path,.sticker,.nv-stree-row)[data-work-spot]:not([data-work],[data-hand]) {
  box-shadow:0 0 0 1px var(--nv-accent),0 0 12px var(--nv-accent-soft);
}
#spoke :is(.capsule.active,.hall-title,#folder-path)[data-work-spot="eye"] {
  border-radius:var(--nv-radius-sm);box-shadow:0 0 0 var(--nv-space-1) var(--nv-accent-soft);
  background-color:var(--nv-accent-soft);
}
#stage-wrap:has(#spoke [data-work-spot="eye"])::after {
  content:"";position:fixed;inset:1px;pointer-events:none;z-index:80;
  border-radius:var(--nv-radius-md);box-shadow:inset 0 0 0 2px color-mix(in srgb,var(--nv-accent) 53%,transparent),
    inset 0 0 16px var(--nv-accent-soft);
  animation:nv-page-read var(--nv-dur-beam) var(--nv-ease-standard) both;
}
@keyframes nv-page-read {0%,100%{opacity:0}14%,59%{opacity:1}}
@property --nv-beam-angle { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
:is(.nv-stree-row,.nv-sp-focus-panel):is([data-work],[data-hand]) { position:relative; }
.nv-stree-row:is([data-work="read"],[data-work="write"],[data-work="tool"]) { background:var(--nv-accent-soft); color:var(--nv-accent-ink); }
:is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work],[data-hand],.ai-beam) {
  --nv-rim:color-mix(in srgb,var(--nv-accent) 46%,transparent);
  --nv-light:color-mix(in srgb,var(--nv-accent) 26%,transparent);
  --nv-ambient:0 0 transparent;
}
:is(.sticker,.nv-stree-row,.nv-sp-focus-panel)[data-work=failed] {
  --nv-rim: color-mix(in srgb,var(--nv-warn) 55%,transparent);
  --nv-light: transparent;
  box-shadow: inset 0 0 0 1px var(--nv-rim);
}
.sticker[data-work],.sticker[data-hand],.sticker.ai-beam { --nv-ambient:var(--nv-shadow-sticker); }
.sticker.dragging[data-work],.sticker.dragging[data-hand],.sticker.resizing[data-hand],.nv-sp-focus-panel[data-work] { --nv-ambient:var(--nv-shadow-lift); }
:is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work="read"],[data-work="tool"]) {
  box-shadow:inset 0 0 0 1px var(--nv-rim),0 0 10px var(--nv-light),var(--nv-ambient);
}
.sticker[data-work-media="image"]:is([data-work="read"],[data-work="seen"],[data-work-spot="eye"]) {
  position:relative;
  box-shadow:inset 0 0 0 1.5px var(--nv-accent),0 0 16px var(--nv-light),var(--nv-ambient);
}
.sticker[data-work-media="image"]:is([data-work="read"],[data-work="seen"],[data-work-spot="eye"])::before {
  content:''; position:absolute; inset:0; border-radius:inherit; pointer-events:none; z-index:44;
  background:linear-gradient(180deg,transparent 0%,color-mix(in srgb,var(--nv-accent) 26%,transparent) 48%,color-mix(in srgb,var(--nv-accent) 52%,transparent) 50%,color-mix(in srgb,var(--nv-accent) 22%,transparent) 53%,transparent 100%);
  background-size:100% 200%;
  animation:nv-image-scan var(--nv-dur-beam) var(--nv-ease-standard) infinite;
}
:is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work="write"],[data-hand],.ai-beam) {
  box-shadow:0 0 0 1px var(--nv-rim),0 0 18px 2px var(--nv-light),var(--nv-ambient);
}
:is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work="write"],[data-hand],.ai-beam)::after {
  content:''; position:absolute; inset:0; border-radius:inherit; padding:2px;
  pointer-events:none; z-index:45;
  background:conic-gradient(from var(--nv-beam-angle),var(--nv-light) 0deg,var(--nv-light) 175deg,
    var(--nv-rim) 270deg,var(--nv-accent) 330deg,var(--nv-light) 360deg);
  mask:linear-gradient(var(--nv-photo-paper) 0 0) content-box,linear-gradient(var(--nv-photo-paper) 0 0);
  mask-composite:exclude; animation:nv-swarm-beam var(--nv-dur-beam) linear infinite;
}
.nv-stree-row:is([data-work="write"],[data-hand])::after { padding:1px; }
/* A short, static receipt on the original. Never replay a tool on loading a past conversation. */
:is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work="saved"],[data-work="seen"]) {
  box-shadow:inset 0 0 0 1px var(--nv-rim),0 0 12px var(--nv-light),var(--nv-ambient);
  animation:nv-work-receipt var(--nv-dur-mist) var(--nv-ease-standard) both;
}
@keyframes nv-work-in { from { opacity:.25;transform:translateY(2px) scale(.88); } to {opacity:1;transform:none;} }
@keyframes nv-work-replace {from {clip-path:inset(0 100% 0 0);} to {clip-path:inset(0);}}
@keyframes nv-work-receipt {
  0%,35% {box-shadow:inset 0 0 0 1px var(--nv-rim),0 0 12px var(--nv-light),var(--nv-ambient);}
  to {box-shadow:var(--nv-ambient);}
}
@keyframes nv-swarm-beam { to { --nv-beam-angle:360deg; } }
@keyframes nv-image-scan {
  0% { background-position:0% -100%; opacity:.55; }
  50% { opacity:1; }
  100% { background-position:0% 200%; opacity:.55; }
}
@media (prefers-reduced-motion:reduce) {
  #stage-wrap:has(#spoke [data-work-spot="eye"])::after {animation:none;}
  :is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work="saved"],[data-work="seen"]) {animation:none;}
  .sticker[data-work-media="image"]:is([data-work="read"],[data-work="seen"],[data-work-spot="eye"])::before {
    animation:none; background:color-mix(in srgb,var(--nv-accent) 12%,transparent);
  }
  :is(.sticker,.nv-stree-row,.nv-sp-focus-panel):is([data-work="write"],[data-hand],.ai-beam)::after {
    animation:none; background:var(--nv-accent);
  }
}
`
