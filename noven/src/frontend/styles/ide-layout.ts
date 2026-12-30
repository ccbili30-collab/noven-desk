/**
 * 选中态、专注视图、卡片和文档编辑。
 * @module noven-shell/client/styles/ide-layout
 */
export const IDE_LAYOUT_CSS = `
[aria-current]:not([aria-current='false']), [aria-selected='true'], [aria-checked='true'], [aria-pressed='true']:not(.nv-action), [data-active='true'], [data-current='true'], [data-selected='true'], [data-on], [class*='selectedFill'] { color: var(--nv-select) !important; }
[aria-current]:not([aria-current='false']):not(:hover), [aria-selected='true']:not(:hover), [aria-checked='true']:not([role='switch']):not(:hover), [aria-pressed='true']:not(.nv-action):not(:hover), [data-active='true']:not(:hover), [data-current='true']:not(:hover), [data-selected='true']:not(:hover), [data-on]:not(:hover), [class*='selectedFill']:not(:hover), .nv-tree-newmenu [class*='selectedFill'] [class*='itemIcon'], .nv-tree-row[data-current='true'] .nv-tree-glyph { color: var(--nv-select); }
[aria-selected='true'] [class*='title'], [aria-current]:not([aria-current='false']) [class*='title'] { color: var(--nv-select) !important; }
[data-canvas-fullscreen]:not([data-work]) { grid-template-columns: minmax(0px, 1fr) !important; }
[data-work][data-canvas-fullscreen] { grid-template-columns: minmax(0px, 1fr) !important; }
[data-canvas-fullscreen] [data-sidebar-right-panel] { display: none !important; }
[data-canvas-fullscreen] [data-sidebar-right-canvas-host] { left: 0 !important; right: 0 !important; }
.nv-canvas[data-canvas-fullscreen] { position: fixed; inset: 0; z-index: 900; width: auto; height: auto; background: var(--nv-surface); }
html[data-noven-subject='conversation'] [data-center-col] [data-phase='hero'] { background: radial-gradient(circle at 50% 26%, color-mix(in srgb, var(--nv-accent) 13%, transparent) 0%, color-mix(in srgb, var(--nv-accent) 4%, transparent) 30%, transparent 56%), var(--nv-surface); }
html[data-noven-subject='conversation'] [data-center-col] [data-phase='hero'] [data-conversation-scroll] { padding-bottom: 17vh; }
html[data-noven-subject='conversation'] [data-center-col] [data-phase='hero'] [data-composer-seat] { max-width: 660px; width: 100%; margin-inline: auto; }
html[data-noven-subject='conversation'] [data-center-col] [data-phase='hero'] [data-conversation-hero-shell] { overflow: visible; }
html[data-noven-conversation-appearance] [data-center-col] [data-phase='hero'] { background-color: transparent; background-image: var(--noven-conversation-background-image, none); background-position: var(--noven-conversation-background-position, center); background-size: cover; }
[data-conversation-hero-shell] [class*='headline'] { display: block; }
[data-conversation-hero-shell] [class*='fishHitbox'] { display: block; width: 100%; }
[data-conversation-hero-shell] .nv-create-intro { margin: 0 auto; }
.nv-sp-host { position: relative; width: 100%; height: 100%; overflow: hidden; background: var(--nv-canvas); }
.nv-link-options { display: grid; min-width: 0; max-height: 45vh; overflow-y: auto; gap: 4px; margin-top: 10px; grid-template-columns: minmax(0, 1fr); color: var(--nv-secondary-text); }
.nv-link-options button { justify-content: flex-start; min-width: 0; }
.nv-link-options span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nv-layout-notice { position:absolute; bottom:calc(18px + max(var(--nv-input-clearance,0px), var(--nv-work-clearance,0px)));z-index:35;left:50%;transform:translateX(-50%);
  width:max-content;max-width:calc(100% - 32px);box-sizing:border-box;display:flex;align-items:center;
  flex-wrap:wrap;gap:var(--nv-tool-gap);padding:var(--nv-corner-inline) var(--nv-corner-inline) var(--nv-corner-inline) var(--nv-tool-edge);
  border-radius:var(--nv-tool-edge);color:var(--nv-primary-text);background:var(--nv-surface);
  border:1px solid var(--nv-divider);box-shadow:var(--nv-shadow-pill);font:var(--nv-label); }
.nv-layout-notice > span {overflow-wrap:anywhere;min-width:0;}
.nv-layout-status { display:flex;align-items:center;gap:var(--nv-corner-tool);padding-right:var(--nv-corner-inline); }
.nv-layout-status > svg, .nv-layout-notice > svg { color:var(--nv-warn);flex:none; }
.nv-layout-notice .nv-action-bar { margin-left:auto; }
.nv-sp-focus-panel > .nv-layout-notice {
  position:static;transform:none;z-index:auto;flex:none;width:100%;max-width:100%;justify-content:center;
  border:0;border-top:1px solid var(--nv-divider);border-radius:0;box-shadow:none;
}
.nv-sp-focus-panel > .nv-layout-notice .nv-action-bar { margin-left:0; }
.nv-sp-frame[aria-busy="true"] { opacity: 0; }
.nv-sp-frame[aria-disabled="true"] { pointer-events: none; }
.nv-sp-host[data-noven-material='frosted'] .nv-sp-frame,
.nv-sp-focus-panel[data-noven-material='frosted'] > .nv-sp-focus-body { backdrop-filter: blur(var(--nv-scene-blur, 0px)); }
.nv-sp-frame { width: 100%; height: 100%; border: none; display: block; }
.nv-sp-focus-bg {
  --nv-document-foot:min(25%,max(12px,var(--nv-work-clearance,0px) + 12px));
  position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;
  padding:0 0 var(--nv-document-foot);
  background:var(--nv-bg-hall-image) var(--nv-bg-hall-color);
  background-size:var(--nv-bg-hall-size);background-position:var(--nv-bg-hall-pos);
  transition:padding var(--nv-dur-panel) var(--nv-ease-standard);
}
.nv-focus-trail {display:flex;max-width:min(36%,340px);min-width:30px;align-items:center;gap:8px;color:var(--nv-secondary-text);font-size:13px;}
.nv-focus-trail > button {display:flex;align-items:center;gap:7px;height:32px;min-width:0;padding-inline:7px;border-radius:9px;font-size:14px;font-weight:570;flex-shrink:0;max-width:calc(100% - 9px);color:var(--nv-primary-text);}
.nv-focus-trail > button:has(+span) {max-width:60%;}
.nv-focus-trail > button:hover:enabled {background:var(--nv-hover);}
.nv-focus-trail span {white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nv-focus-trail svg {flex:none;color:var(--nv-secondary-text);}
.nv-focus-trail:after {content:"";height:14px;width:1px;flex:none;background:var(--nv-divider);}
.nv-sp-focus-panel {container-type:inline-size;}
.nv-sp-focus-head .nv-sp-focus-title {flex:1;}
@container (max-width:620px) {
  .nv-focus-trail {max-width:36px;gap:4px;}
  .nv-focus-trail span,.nv-focus-trail button svg:last-child {display:none;}
  .nv-focus-trail > button {max-width:32px;}
}
.nv-page-cover {display:flex;align-items:center;flex-direction:column;gap:12px;max-width:90%;padding:16px;}
.nv-page-cover > svg {color:var(--nv-accent);}
.nv-page-cover > strong {font:var(--nv-heading);color:var(--nv-primary-text);overflow-wrap:anywhere;}
.nv-page-cover .nv-action[data-caption] {margin-top:4px;padding-inline:20px;border-radius:11px;}
.nv-sp-focus-bg.is-full { padding:0 0 var(--nv-document-foot);background:var(--nv-canvas); }
.nv-sp-focus-panel { width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--nv-surface); }
.nv-sp-focus-panel:has(.nv-card-author):not(.is-full) { width:min(var(--card-width,656px),100%);height:min(var(--card-height,460px),100%) }
.nv-card-author { flex:1;position:relative;min-height:0;display:flex;flex-direction:column }
.nv-card-author iframe { flex:1;width:100%;min-height:0;border:0;background:var(--nv-surface) }
.nv-card-bar,.nv-card-tools { display:flex;align-items:center;gap:2px;font:500 12px/1.3 var(--nv-font-sans);color:var(--nv-secondary-text) }
.nv-card-bar:empty,.nv-card-tools:empty,.nv-card-tools[hidden] { display:none }
.nv-card-bar:not(:empty) { padding-right:8px;margin-right:4px;border-right:1px solid var(--nv-divider);white-space:nowrap }
.nv-card-tools,.nv-card-feedback { position:absolute;z-index:1;flex-wrap:wrap;max-width:calc(100% - 10px);width:max-content;padding:4px;border:1px solid var(--nv-divider);border-radius:var(--nv-radius-md);background:var(--nv-surface);box-shadow:var(--nv-shadow-pill) }
.nv-card-feedback { top:8px;left:50%;transform:translateX(-50%);font-size:12px;padding:6px 10px;color:var(--nv-secondary-text);pointer-events:none }
.nv-card-feedback[role=alert] { color:var(--nv-danger) }
.nv-card-bar button,.nv-card-tools button { cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;border:none;border-radius:var(--nv-radius-sm);background:transparent;color:inherit;font:inherit;height:26px;min-width:26px;padding:0 6px;transition:background var(--nv-dur-micro) var(--nv-ease-out) }
.nv-card-tools button:hover,.nv-card-bar button:hover,.nv-card-bar button[aria-pressed=true] { background:var(--nv-accent-soft);color:var(--nv-accent-deep) }
.nv-card-tools .nv-card-remove:hover { color:var(--nv-danger);background:var(--nv-danger-soft) }
.nv-card-back { transform:rotate(180deg);display:flex }
.nv-card-tools label { display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 6px;font-size:11px }
.nv-card-tools input[type=color] { width:28px;height:24px;border:none }
.nv-card-tools input { width:120px;accent-color:var(--nv-accent) }
.nv-card-tools:has(.nv-card-crop) { width:220px;justify-content:space-between }
.nv-card-crop { width:100%;border-top:1px solid var(--nv-divider);padding-block:5px }
.nv-sp-focus-panel.is-full { width: 100%; height: 100%; border-radius: 0; border: 0; box-shadow: none; }
.nv-sp-focus-head { flex: none; height:var(--nv-bar-height); padding:0 var(--nv-tool-edge); display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 1px solid var(--nv-divider); background: var(--nv-surface); }
.nv-sp-focus-title small { font:var(--nv-label); color:var(--nv-secondary-text); }
.nv-sp-focus-title { min-width:0; font:var(--nv-heading); color: var(--nv-primary-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nv-card-bar:has(.nv-media-tools) { padding-right:0; margin-right:0; border:0; }
.nv-media-tools {display:flex;}
.nv-card-bar .nv-fp-bar-acts { flex-wrap:nowrap; gap:var(--nv-tool-gap); }
.nv-card-bar .nv-fp-bar-acts:empty, .nv-card-bar:has(> .nv-fp-bar-acts:only-child:empty) { display:none; }
.nv-card-bar .nv-fp-bar-acts button { height:var(--nv-hit-tool); font:var(--nv-label); color:var(--nv-secondary-text); }
.nv-sp-focus-actions { display: inline-flex; align-items: center; gap: var(--nv-tool-gap); }
.nv-sp-focus-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
.nv-sp-focus-body > * { flex: 1; min-height: 0; }
.nv-fp-media-wrap, .nv-fp-code-wrap { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--nv-surface); }
.nv-fp-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; padding: 7px 14px; border-bottom: 1px solid var(--nv-divider); background: var(--nv-pane); flex: none; }
.nv-fp-meta[role=alert] { white-space:normal; overflow-wrap:anywhere; color:var(--nv-danger); }
.nv-fp-meta { font-size: 11.5px; color: var(--nv-secondary-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nv-fp-bar-acts { display: inline-flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; max-width: 100%; margin-left: auto; }
.nv-fp-btn { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; white-space: nowrap; height: 24px; padding: 0 9px; border-radius: 6px; border: 1px solid var(--nv-divider); background: var(--nv-surface); color: var(--nv-primary-text); font-size: 11.5px; font-weight: 500; cursor: pointer; text-decoration: none; transition: background var(--nv-dur-fast) var(--nv-ease-standard), border-color var(--nv-dur-fast) var(--nv-ease-standard); }
.nv-fp-btn:hover:not(:disabled) { background: var(--nv-hover); }
.nv-fp-btn:disabled { opacity: .45; cursor: default; }
.nv-fp-btn.is-on { border-color: var(--nv-accent); background: var(--nv-accent-soft); color: var(--nv-accent-deep); }
.nv-fp-saved { font-size: 11.5px; color: var(--nv-accent-deep); font-weight: 500; }
.nv-fp-img-stage { flex: 1; min-height: 0; overflow: auto; display: flex; align-items: flex-start; justify-content: flex-start; padding: 20px; background-color: var(--nv-pane); background-image: linear-gradient(45deg, color-mix(in srgb, var(--nv-divider) 42%, transparent) 25%, transparent 25%), linear-gradient(-45deg, color-mix(in srgb, var(--nv-divider) 42%, transparent) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, color-mix(in srgb, var(--nv-divider) 42%, transparent) 75%), linear-gradient(-45deg, transparent 75%, color-mix(in srgb, var(--nv-divider) 42%, transparent) 75%); background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0; }
.nv-fp-img { margin:auto;flex:none;cursor:zoom-in;max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 4px; box-shadow: var(--nv-shadow-lift); }
.nv-fp-img.is-actual { cursor:zoom-out;max-width: none; max-height: none; }
.nv-fp-img.is-pixel { image-rendering: pixelated; }
.nv-fp-video-stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: var(--dsw-static-neutral-bluish-1000); padding: 12px; }
.nv-fp-video { max-width: 100%; max-height: 100%; border-radius: 6px; outline: none; }
.nv-fp-frame { flex: 1; width: 100%; height: 100%; min-height: 0; border: 0; background: var(--nv-surface); }
.nv-fp-code-area { flex: 1; width: 100%; min-height: 0; border: 0; outline: none; resize: none; padding: 16px 20px; background: var(--nv-surface); color: var(--nv-primary-text); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12.5px; line-height: 1.6; tab-size: 2; }
.nv-fp-center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 32px; color: var(--nv-secondary-text); }
.nv-fp-binary { gap: 8px; text-align: center; }
.nv-fp-error code { font-size: 12px; padding: 3px 8px; border-radius: 6px; background: var(--nv-pane); color: var(--nv-secondary-text); }
.nv-program-cover { display:grid; justify-items:center; gap:var(--nv-tool-edge); color:var(--nv-secondary-text); }
.nv-program-cover > svg { color:var(--nv-accent-ink); }
.nv-program-cover strong { font:var(--nv-label); overflow-wrap:anywhere; }
.nv-fp-audio-card { display: flex; flex-direction: column; gap: 14px; width: min(440px, 90%); padding: 20px; border-radius: 12px; border: 1px solid var(--nv-divider); background: var(--nv-pane); }
.nv-fp-audio-card audio { width: 100%; }
.nv-fp-bin-ic { color: var(--nv-secondary-text); opacity: .7; }
.nv-fp-bin-hint { font-size: 12.5px; color: var(--nv-secondary-text); }
`
