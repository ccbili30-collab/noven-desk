/**
 * 工作台外壳，文件树、文档内容和新建对话框。
 * @module noven-shell/client/styles/workbench-shell
 */
export const WORKBENCH_SHELL_CSS = `
.nv-stree { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 0; user-select: none; }
.nv-stree-rail { align-items: center; padding: 8px 0; gap: 6px; width: 100%; }
.nv-stree-rail-list { display: flex; flex-direction: column; align-items: center; gap: 8px; flex: 1; min-height: 0; width: 100%; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; padding: 4px 0; }
.nv-stree-rail-list::-webkit-scrollbar { display: none; }
.nv-stree-rail-btn { position:relative; }
.nv-stree-rail-theme { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; box-sizing: border-box; flex: none; padding: 0; border: 1.5px solid color-mix(in srgb, var(--nv-divider) 90%, transparent); border-radius: 9px; background: var(--nv-surface); color: var(--nv-primary-text); font-size: 13px; font-weight: 600; line-height: 1; cursor: pointer; overflow: hidden; transition: border-color var(--nv-dur-micro), background var(--nv-dur-micro), color var(--nv-dur-micro); }
.nv-stree-rail-theme:hover { border-color: var(--nv-accent); color: var(--nv-accent-deep); background: var(--nv-accent-soft); }
.nv-stree-rail-theme.is-active { border-color: var(--nv-accent); background: var(--nv-accent-soft); color: var(--nv-accent-deep); }
.nv-stree-rail-theme.has-avatar { background: transparent; }
.nv-stree-rail-theme img { width: 100%; height: 100%; object-fit: cover; display: block; -webkit-user-drag: none; user-select: none; }
.nv-stree-rail-badge { position: absolute; top: 0; right: 0; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 999px; background: var(--nv-accent); color: var(--nv-surface); font-size: 9.5px; font-weight: 700; line-height: 14px; text-align: center; pointer-events: none; }
.nv-stree-rail-foot { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 100%; padding-top: 6px; border-top: 1px solid color-mix(in srgb, var(--nv-divider) 65%, transparent); flex: none; }
.nv-stree-root-row,.nv-stree-row {
  flex:none;display:flex;align-items:center;min-width:0;height:var(--nv-row-height); padding:0 4px;
  color:var(--nv-page-ink);border-radius:var(--nv-corner-tool);font:400 14px/20px var(--nv-font-sans);
  transition:background-color var(--nv-dur-micro) var(--nv-ease-out);
}
.nv-stree-root-row {height:var(--nv-hit-nav);font:var(--nv-label)}
.nv-stree-root-row:hover,.nv-stree-row:hover {background-color:var(--nv-hover)}
.nv-stree-root-main,.nv-stree-main {
  display:flex;align-items:center;height:100%;min-width:0;flex:1;text-align:left;
  padding:0; gap:8px; border:0; background:none; color:inherit; font:inherit; touch-action:none;
  border-radius:var(--nv-corner-inline)
}
.nv-stree-row:not(:has(.nv-stree-fold)) {padding-left:calc(4px + var(--nv-hit-inline))}
.nv-stree .nv-stree-row[data-entry-path].folder-drop-hot {background:var(--nv-accent-soft);box-shadow:inset 0 0 0 1px var(--nv-accent);color:var(--nv-accent-ink)}
.nv-stree-row[data-entry-path] .nv-stree-main {cursor:grab}
.nv-stree-row[data-entry-path] .nv-stree-main:active {cursor:grabbing}
.nv-stree-root-ic,.nv-stree-ic {display:flex;align-items:center;justify-content:center;flex:none;color:var(--nv-secondary-text);width:var(--nv-icon)}
.nv-stree-root-lbl,.nv-stree-lbl {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nv-project-row {font:var(--nv-book-label);color:var(--nv-primary-text)}
.nv-project-row .nv-stree-root-ic {color:var(--nv-book-ink);width:var(--nv-book-size)}
.nv-project-row .nv-stree-root-main {flex:0 1 auto;gap:var(--nv-nav-inset);padding-inline:var(--nv-tool-gap)}
.nv-project-row .nv-tree-search-trigger {margin-inline-start:auto}
.nv-stree-root-row .nv-stree-root-main:focus-visible {outline-color:var(--nv-accent-ink)}
.nv-stree-trash-zone .nv-stree-root-main {gap:var(--nv-space-3)}
.nv-stree-fold svg {width:13px;height:13px;stroke-width:1.55}
.nv-stree :is(.nv-stree-row,.nv-stree-root-row) .nv-stree-fold {color:var(--nv-secondary-text)}
.nv-project-row .nv-action:not(.nv-stree-fold) svg {stroke-width:1.32}
.nv-stree-ic:has([data-icon^="folio"],[data-icon="theme"]){color:var(--nv-folder-ink,var(--nv-secondary-text))}
.nv-stree-ic [data-icon=file] {stroke-width:1.25}
.nv-stree-scroll {flex:1;min-height:0;overflow:auto;padding:6px 0 8px;scrollbar-width:none;overscroll-behavior:contain}
.nv-stree-scroll::-webkit-scrollbar {display:none}
.nv-stree-trunk {margin-inline-start:calc(var(--nv-hit-nav) / 2)}
/* 两级常规缩进之后逐步让位给名字。始终给文件名留出开头、结尾和扩展名的位置。 */
.nv-stree-children {
  margin-inline-start:clamp(0px,calc((100% - 160px) / 3),var(--nv-indent));
  margin-inline-start:round(nearest,clamp(0px,calc((100% - 160px) / 3),var(--nv-indent)),2px);
}
.nv-stree-node {position:relative}
.nv-stree-node::before,.nv-stree-node::after {
  content:'';position:absolute;left:0;pointer-events:none;
}
.nv-stree-node::before {width:7px;top:0;height:calc(var(--nv-row-height) / 2 + 1px);border:solid var(--nv-tree-line);border-width:0 0 1px 1px;border-bottom-left-radius:6px}
.nv-stree-node:not(:has(> .nv-stree-row > .nv-stree-fold))::before {width:24px}
.nv-stree-node:not(:last-child)::after {top:calc(var(--nv-row-height) / 2 - 6px);bottom:0;width:1px;background:var(--nv-tree-line)}
.nv-stree-row.is-selected {background:var(--nv-accent-soft); color:var(--nv-primary-text)}
.nv-stree .is-selected .nv-stree-ic {color:var(--nv-accent-ink)}
.nv-side .nv-stree-row:is(.is-active,[data-canvas-match=item]) {background:var(--nv-current-sheet);color:var(--nv-accent-ink);font-weight:600}
.nv-stree-row:is(.is-active,[data-canvas-match=item]) .nv-stree-ic {color:var(--nv-accent-ink)}
.nv-stree:has([data-canvas-match]) .nv-stree-row.is-active:not(.is-selected,[data-canvas-match=item]) {background:transparent}
.nv-stree [data-canvas-match=inside] {box-shadow:inset 2px 0 var(--nv-accent);color:var(--nv-accent-ink)}
.nv-project-row.is-active {color:var(--nv-accent-ink)}
.nv-tree-caption {display:flex;align-items:baseline;overflow:hidden;min-width:0}
.nv-tree-caption>span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.nv-tree-caption>span:not(:first-child) {flex-shrink:0;max-width:40%}
.nv-tree-suffix {font-size:12px;color:var(--nv-secondary-text)}
.nv-stree .nv-stree-row:is(.is-active,.is-selected,[data-canvas-match=item]) .nv-tree-suffix {color:inherit}
.nv-project-row:not(.is-active) [data-bookmark] {visibility:hidden}
.nv-stree-trash-zone { border-radius:var(--nv-corner-tool); transition:background var(--nv-dur-micro), box-shadow var(--nv-dur-micro); }
.nv-stree-trash-zone .nv-stree-root-main { padding-inline:6px; }
.nv-stree-trash-zone.is-drop-hot { background:var(--nv-danger-soft); box-shadow:inset 0 0 0 1.5px var(--nv-danger); }
.nv-stree-trash-zone .nv-stree-trunk { max-height:32vh; overflow:auto; }
.nv-stree-aux-item,.nv-stree-leaf { color:var(--nv-secondary-text); }
.nv-stree-aux-item:hover,.nv-stree-leaf:hover { color:var(--nv-primary-text); }
.nv-stree .nv-stree-act { opacity:0; transition:opacity var(--nv-dur-micro),background var(--nv-dur-micro); }
.nv-stree :is(.nv-stree-root-row,.nv-stree-row):is(:hover,:focus-within) .nv-stree-act,.nv-stree .nv-stree-act[aria-expanded="true"] { opacity:1; }
@media(hover:none) { .nv-stree .nv-stree-act { opacity:1; } }
.nv-stree-aux-list { padding-left:var(--nv-indent); }
.nv-air-batch { flex:none; min-width:18px; height:18px; padding:0 5px; border-radius:999px; background:var(--nv-accent-ink); color:var(--nv-surface); font-size:11px; font-weight:700; display:grid; place-items:center; }
 .nv-stree-search { display:flex; align-items:center; flex:1; min-width:0; padding-inline:4px; height:var(--nv-hit-tool); border-radius:var(--nv-corner-inline); background:var(--nv-surface); }
.nv-stree-search:focus-within { box-shadow:inset 0 0 0 1px var(--nv-accent); }
.nv-stree-search-in { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; color: var(--nv-primary-text); font-size: 12px; }
.nv-stree-search-in::placeholder { color: var(--nv-secondary-text); opacity: .75; }
.nv-stree-search-empty { padding: 14px 10px; font-size: 12px; color: var(--nv-secondary-text); text-align: center; }
.nv-stree-search-sub { font-size: 10.5px; color: var(--nv-secondary-text); opacity: .7; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nv-doc-bn { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; background: var(--nv-surface); font-family: inherit; }
.nv-doc-bn .bn-container { min-height: 100%; width: 100%; }
.nv-doc-bn .bn-container .bn-block-content[data-content-type='heading'] > :is(h1,h2,h3,h4,h5,h6).bn-inline-content {font-size:1em;line-height:1.36;text-wrap:balance;}
.nv-doc-bn .bn-container .bn-block-content[data-content-type='heading'] {line-height:1.36;}
.nv-doc-readout .nv-fp-saved {display:inline-grid;place-items:center;width:var(--nv-hit-inline);height:var(--nv-hit-inline);}
.nv-doc-readout { display: flex; min-height:var(--nv-hit-main); box-sizing:border-box; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap:var(--nv-corner-tool); padding:3px var(--nv-tool-edge); border-top: 1px solid var(--nv-divider); color: var(--nv-secondary-text); font-size: 11.5px; }
.nv-doc-readout select { min-width: 0; max-width: min(60%, 24em); flex: 1; font: inherit; color: inherit; background: var(--nv-surface); border: none; cursor: pointer; }
.nv-doc-readout [role="note"] { flex: 1 1 100%; }
.nv-doc-paper { display: flex; position: relative; min-height: 0; flex: 1; }
.nv-doc-marks { position: absolute; inset: 8px 10px 8px auto; width: 4px; pointer-events: none; }
.nv-doc-marks i { position: absolute; width: 100%; height: 2px; background: var(--nv-divider); }
.nv-doc-marks i.is-active { background: var(--nv-accent); }
.nv-doc-plain-with-lines { position: relative; flex: 1; min-width: 0; min-height: 0; display: flex; overflow: hidden; }
.nv-doc-plain-with-lines .nv-fp-code-area { min-width: 0; box-sizing: border-box; white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: hidden; }
.nv-doc-ruler { position: absolute; box-sizing: border-box; visibility: hidden; overflow: hidden; pointer-events: none; user-select: none; }
.nv-doc-line-numbers { flex: none; padding: 16px 8px 0 0; border-right: .5px solid var(--nv-divider); background: var(--nv-surface); color: var(--nv-secondary-text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; line-height: 20px; text-align: right; user-select: none; overflow: hidden; }
.nv-doc-line-numbers pre { position: relative; margin: 0; font: inherit; }
.nv-doc-line-numbers pre span { position: absolute; right: 0; }
.nv-doc-bn .bn-container .bn-editor { box-sizing:border-box; width:100%; max-width:calc(68ch + 96px); margin-inline:auto; }
.nv-doc-bn .bn-block-content[data-content-type='heading']:is(:not([data-level]),[data-level='1']) { font-size: 2em !important; }
.nv-doc-bn .bn-block-content[data-content-type='heading'][data-level='2'] { font-size: 1.5em !important; }
.nv-doc-bn .bn-block-content[data-content-type='heading'][data-level='3'] { font-size: 1.25em !important; }
.nv-doc-bn ::selection { background: color-mix(in srgb, var(--nv-accent) 30%, transparent); color: inherit; }
.nv-doc-bn ::-moz-selection { background: color-mix(in srgb, var(--nv-accent) 30%, transparent); color: inherit; }
body { --bn-font-family: inherit; --bn-colors-editor-text: var(--nv-primary-text); --bn-colors-editor-background: var(--nv-surface); --bn-colors-menu-text: var(--nv-primary-text); --bn-colors-menu-background: var(--nv-surface); --bn-colors-tooltip-text: var(--nv-inverse-text); --bn-colors-tooltip-background: var(--nv-inverse-surface); --bn-colors-hovered-text: var(--nv-primary-text); --bn-colors-hovered-background: var(--nv-accent-soft); --bn-colors-selected-text: var(--nv-primary-text); --bn-colors-selected-background: var(--nv-accent-soft); --bn-colors-disabled-text: var(--nv-secondary-text); --bn-colors-disabled-background: var(--nv-canvas); --bn-colors-shadow: var(--dsw-alias-bg-mask-2); --bn-colors-border: var(--nv-divider); --bn-colors-side-menu: var(--nv-secondary-text); --bn-border-radius: 8px; --bn-border-radius-small: 6px; --bn-border-radius-medium: 8px; --bn-border-radius-large: 12px; }
.bn-toolbar { background-color: var(--nv-accent) !important; border-color: transparent !important; box-shadow: 0 10px 28px var(--dsw-alias-bg-mask-2) !important; }
.bn-toolbar .mantine-ActionIcon-root, .bn-toolbar .mantine-Button-root, .bn-toolbar .bn-select, .bn-toolbar .bn-select-text, .bn-toolbar svg { color: var(--nv-inverse-text) !important; background-color: transparent !important; }
.bn-toolbar .mantine-ActionIcon-root:hover, .bn-toolbar .mantine-Button-root:hover { background-color: color-mix(in srgb, var(--nv-inverse-text) 18%, transparent) !important; color: var(--nv-inverse-text) !important; }
.bn-toolbar .mantine-ActionIcon-root[data-selected], .bn-toolbar .mantine-Button-root[data-selected] { background-color: color-mix(in srgb, var(--nv-inverse-text) 26%, transparent) !important; color: var(--nv-inverse-text) !important; }
.bn-toolbar .mantine-ActionIcon-root[data-disabled], .bn-toolbar .mantine-Button-root[data-disabled] { background-color: transparent !important; color: color-mix(in srgb, var(--nv-inverse-text) 55%, transparent) !important; }
.nv-doc-bn .bn-editor { padding: 12px clamp(32px, 7%, 48px) 140px; font-family: inherit; font-size: calc(16px * var(--nv-doc-zoom, 1)); }
button.nv-chrome-icon-button, .nv-chrome-icon-button { display: inline-flex; width: 28px; min-width: 28px; height: 28px; flex: none; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--nv-secondary-text); cursor: pointer; overflow: hidden; white-space: nowrap; transition: color var(--nv-dur-micro) var(--nv-ease-out), background var(--nv-dur-micro) var(--nv-ease-out); }
button.nv-chrome-icon-button:hover:not(:disabled), .nv-chrome-icon-button:hover { color: var(--nv-accent-deep); background: var(--nv-accent-soft); }
.nv-chrome-icon-button[data-active], .nv-chrome-icon-button[data-active='true'] { color: var(--nv-select); background: var(--nv-accent-soft) !important; }
.nv-chrome-icon-button svg { width: 16px; height: 16px; flex: none; }
.nv-canvas-missing { padding: 40px; text-align: center; color: var(--nv-secondary-text); }
.nv-import { display: grid; gap: 10px; color: var(--nv-primary-text); overflow-wrap: anywhere; font-size: 13px; min-width: 0; }
.nv-import ul { margin: 0; padding: 8px 16px; border-radius: 10px; list-style: none; background: var(--nv-pane); max-height: min(26vh, 160px); overflow: auto; line-height: 1.8; }
.nv-create-label select { display: block; margin-top: 8px; font-weight: 400; }
.nv-import-choice { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.nv-import-path { color: var(--nv-secondary-text); font-size: 12px; }
.nv-create-label { display: block; font-size: 13px; font-weight: 600; color: var(--nv-primary-text); margin: 14px 0 8px; }
.nv-create-label:first-child { margin-top: 0; }
.nv-create-name { width: 100%; height: 44px; box-sizing: border-box; border: 1px solid var(--nv-divider); border-radius: 12px; padding: 0 14px; font-size: 14px; outline: none; background: var(--nv-surface); color: var(--nv-primary-text); }
.nv-create-name:focus { border-color: var(--nv-accent); }
.nv-create-name::placeholder { color: var(--nv-secondary-text); }
`
