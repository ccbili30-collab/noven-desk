/**
 * [设计意图] 手边的按钮要能盲点，按下后也要留在指下。
 * 热区和图形分开定尺，按钮只变底色。门、灯和手牌仍按各自真实支点运动。
 * 只统一同类动作，不能为了统一动画让目标位移，跨文档也共用这份样式。
 */
export const ACTION_CSS=`
:root {
  --nv-hit-inline: 24px;
  --nv-hit-tool: 28px;
  --nv-hit-main: 32px;
  --nv-hit-nav: 36px;
  --nv-icon: 16px;
  --nv-tool-gap: 4px;
  --nv-tool-edge: 12px;
  --nv-bar-height: 44px;
  --nv-corner-inline: 6px;
  --nv-corner-tool: 8px;
  --nv-row-height: 28px;
  --nv-nav-inset: 10px;
  --nv-nav-stroke: 1.38;
  --nv-nav-label: 500 14px/20px var(--nv-font-sans);
  --nv-book-size: 20px;
  --nv-book-label: 600 16px/22px var(--nv-font-sans);
  --nv-entry-label: 570 15px/normal var(--nv-font-sans);
  --nv-indent: 16px;
  --nv-modal-heading:52px;
  --nv-action-row:56px;
  --nv-heading: 600 14px/20px var(--nv-font-sans);
  --nv-label: 500 13px/20px var(--nv-font-sans);
  --nv-body-copy: 400 15px/24px var(--nv-font-sans);
}
.nv-drop-label { box-sizing:border-box;position:fixed;display:flex;align-items:center;gap:var(--nv-corner-tool); z-index:1; pointer-events:none; padding:6px var(--nv-tool-edge); max-width:min(232px,70vw);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font:var(--nv-label); border:1px solid var(--nv-divider);
  border-radius:var(--nv-corner-tool); color:var(--nv-primary-text); background:var(--nv-surface);
  box-shadow:var(--nv-shadow-pill); }
.nv-drop-label[data-zone$="-trash"] .nv-air-batch {background:var(--nv-danger);color:var(--nv-inverse-text);}
.nv-drop-label[data-zone] { border-color:var(--nv-accent); }
.nv-drop-label[data-zone$="-trash"] { border-color:var(--nv-danger); color:var(--nv-danger); }
body > .nv-drop-label { z-index:901; }
/* Keep the pickup point while exposing the real recipient under a wide sheet. */
.nv-drop-label:is([data-zone="tree"],[data-zone="draft"]) + .nv-air-sticker.is-airborne,
.sticker.dragging.folder-drop-source {opacity:.25}
.nv-drop-label:is([data-zone="tree"],[data-zone="draft"]) + .nv-air-sticker.is-airborne > * {visibility:hidden}
.nv-object-button { box-sizing:border-box;min-width:0;appearance:none;font:inherit;color:inherit; }
.nv-object-button:focus-visible {outline:2px solid var(--nv-accent-deep);outline-offset:-2px;}
.nv-action-bar { display:flex; flex:none; align-items:center; gap: var(--nv-tool-gap); }
.nv-action {
  --hit: var(--nv-hit-tool);
  box-sizing:border-box; display:inline-flex; flex:none; justify-content:center; align-items:center;
  width:var(--hit); height:var(--hit); min-width:0; margin:0; padding:0; gap:8px;
  font:var(--nv-label); white-space:nowrap; vertical-align:middle;
  color:var(--nv-secondary-text); background:transparent; border:0; border-radius:var(--nv-corner-tool);
  cursor:pointer; user-select:none; -webkit-app-region:no-drag;
  transition: background-color var(--nv-dur-micro) var(--nv-ease-out), color var(--nv-dur-micro) var(--nv-ease-out);
}
.nv-action[data-hit="24"] { --hit:var(--nv-hit-inline); border-radius:var(--nv-corner-inline); }
.nv-action[data-hit="32"] { --hit:var(--nv-hit-main); }
.nv-action[data-hit="36"] { --hit:var(--nv-hit-nav); }
.nv-action[data-caption] { width:auto; padding:0 8px; }
.nv-caption { min-width:0; overflow:hidden; text-overflow:ellipsis; }
svg[data-icon] { flex:none; display:block; pointer-events:none; }
.nv-action > svg { width:var(--nv-icon); height:var(--nv-icon); }
.nv-action:hover:enabled { background-color:var(--nv-hover); color:var(--nv-primary-text); }
.nv-action:is([aria-pressed="true"],[aria-haspopup][aria-expanded="true"],:active:enabled) {
  color:var(--nv-accent-ink); background-color:var(--nv-accent-soft);
}
.nv-action:focus-visible { outline:2px solid var(--nv-accent-deep); outline-offset:-2px; }
.nv-action[data-danger]:hover:enabled { color:var(--nv-danger); background-color:var(--nv-danger-soft); }
.nv-action[data-tone="solid"] { background-color:var(--nv-accent); color:var(--nv-on-accent); border-radius:50%; }
.nv-action[data-tone="solid"]:hover:enabled { background-color:color-mix(in srgb,var(--nv-accent) 90%,var(--nv-primary-text)); color:var(--nv-on-accent); }
.nv-action[data-tone="solid"]:active:enabled { background-color:color-mix(in srgb,var(--nv-accent) 82%,var(--nv-primary-text)); }
.nv-action[data-tone="solid"]:focus-visible { outline-offset:2px; }
.nv-action:disabled { color:color-mix(in srgb,var(--nv-secondary-text) 52%,transparent); cursor:default; }
.nv-action:disabled[data-tone="solid"] { background-color:var(--nv-pane); }

.nv-create-entry { width:min(400px,100%); }
.nv-create-entry form { display:grid; gap:var(--nv-tool-edge); }
.nv-create-entry select { height:var(--nv-hit-nav); border:1px solid var(--nv-divider);
  border-radius:var(--nv-corner-tool); padding-inline:var(--nv-tool-edge);
  background:var(--nv-surface); color:var(--nv-primary-text); font:var(--nv-label); }
.nv-create-entry [role=alert] { margin:0; font:var(--nv-label); color:var(--nv-danger); overflow-wrap:anywhere; }

.nv-live-list { width:min(420px,100%); }
.nv-player,.nv-player-name { display:flex;align-items:center;min-width:0;gap:var(--nv-tool-edge); }
.nv-player { height:40px;padding-inline:var(--nv-corner-inline);border-radius:var(--nv-corner-tool); }
.nv-player:is(:hover,:focus-within) { background:var(--nv-hover); }
.nv-player-name { flex:1; height:100%; background:none; border:none; font:var(--nv-label); color:inherit; cursor:pointer; }
.nv-player-mark { width:var(--nv-icon);display:grid;place-items:center;flex:none; }
.nv-player-mark i { width:7px; height:7px; flex:none; border-radius:50%; background:var(--nv-accent); }
.nv-player-name small { color:var(--nv-secondary-text);font:var(--nv-label);max-width:45%; }
.nv-player-name .nv-player-warn { display:flex;align-items:center;gap:var(--nv-tool-gap);flex:none; }
.nv-player-name .nv-player-warn[data-load=high] svg { color:var(--nv-danger); }
.nv-player-name .nv-player-warn[data-load=warn] svg { color:var(--nv-warn); }

.nv-room-art { position:relative; padding-bottom:var(--nv-hit-tool); }
.nv-art-field {position:relative;}
.nv-art-field .nv-art-pick {
  width:100%;height:100%;position:relative;display:grid;place-items:center;overflow:hidden;
  border:none;border-radius:inherit;color:var(--nv-accent-ink);padding:0;
  background:linear-gradient(155deg,var(--nv-accent-soft),var(--nv-pane));cursor:pointer;
}
.nv-art-field .nv-default-sky { position:absolute; inset:10% 0 0; background:currentColor;
  mask-position:center bottom;mask-size:cover;mask-repeat:no-repeat; opacity:.56; }
.nv-art-pick img { position:absolute;inset:0;width:100%;height:100%;object-fit:cover; }
.nv-art-sky {height:120px;border-radius:var(--nv-radius-lg);}
.nv-art-avatar {position:absolute;bottom:0;left:var(--nv-tool-edge);height:60px;width:60px;
  border:3px solid var(--nv-surface); background:var(--nv-surface);border-radius:50%;}
.nv-art-field .nv-art-pen,.nv-art-field .nv-action {
  position:absolute;display:grid;place-items:center;right:var(--nv-corner-tool);width:var(--nv-hit-inline);height:var(--nv-hit-inline);
  border-radius:50%;color:var(--nv-secondary-text);background:var(--nv-surface);box-shadow:var(--nv-shadow-pill);
}
.nv-art-field .nv-art-pen {bottom:var(--nv-corner-tool);}
.nv-art-field .nv-action {top:var(--nv-corner-tool);}
.nv-art-field .nv-art-pick:is(:focus-visible,:hover) .nv-art-pen {color:var(--nv-accent-ink);}
.nv-art-avatar .nv-art-pen {inset:0;margin:auto;opacity:0;}
.nv-art-avatar .nv-art-pick:is(:focus-visible,:hover,[aria-busy=true]) .nv-art-pen {opacity:1;}
.nv-art-avatar .nv-action {right:-10px;top:0;}
`
