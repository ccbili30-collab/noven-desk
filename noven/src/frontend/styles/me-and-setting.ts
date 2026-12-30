/** The shelf and the sidebar expose the same verified project roots. */
export const ME_AND_SETTING_CSS = `
.nv-projdlg-actions { display:flex; gap:10px; }
.nv-mehome { font-size:13px; }
.nv-mehome .nv-meinner { max-width:1016px; gap:32px; padding:clamp(26px,4vw,52px) clamp(20px,4vw,56px); }
.nv-me-profile { display:flex; align-items:center; gap:16px; }
.nv-me-avatar { width: 64px; height: 64px; flex: none; border: 0; border-radius: 50%; padding: 0; overflow: hidden; cursor: pointer; display: grid; place-items: center; color: var(--dsw-static-neutral-bluish-00); font-size: 23px; font-weight: 700; background: radial-gradient(circle at 30% 24%, color-mix(in srgb, var(--nv-accent) 42%, var(--dsw-static-neutral-bluish-00)), color-mix(in srgb, var(--nv-accent) 48%, var(--dsw-static-neutral-bluish-1000)) 58%, color-mix(in srgb, var(--nv-accent) 22%, var(--dsw-static-neutral-bluish-1000))); }
.nv-me-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }

.nv-me-profile-body { flex:1; min-width:0; display:grid; align-content:center; justify-items:start; gap:2px; }
.nv-me-profile-body :is(button,input) { display:block; max-width:100%; padding:0; margin:0; text-align:left;
  color:var(--nv-primary-text); font-family:inherit; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.nv-me-profile-body button { border:0; background:transparent; }
.nv-me-name { font-weight:680; font-size:20px; line-height:30px; }
.nv-me-profile-body .nv-me-bio {color:var(--nv-secondary-text); font-size:13px; line-height:24px;}
.nv-me-heading {display:flex; align-items:center; gap:var(--nv-corner-tool); min-height:32px; margin-bottom:12px;}
.nv-me-heading h2 {font-size:16px; font-weight:650; margin:0; color:var(--nv-primary-text);}
.nv-me-heading span {color:var(--nv-secondary-text); font-variant-numeric:tabular-nums;}
.nv-me-heading .nv-action {margin-left:auto;}
.nv-me-heading .nv-project-search {margin-left:auto;min-width:0;max-width:min(48%,16rem);}
.nv-me-heading .nv-project-search + .nv-action {margin-left:0;}
.nv-project-empty {color:var(--nv-secondary-text);}
.nv-me-shelf {display:grid; gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,252px),1fr));}
.nv-me-libbox {position:relative; min-width:0;}
.nv-me-libbox-hit {width:100%; min-width:0; box-sizing:border-box; display:flex; align-items:center; gap:12px;
  border-radius:var(--nv-radius-md); border:1px solid var(--nv-divider); text-align:left; cursor:pointer;
  background:var(--nv-surface); color:var(--nv-primary-text); padding:16px 44px 16px 16px; min-height:80px; font:inherit;
  transition:background var(--nv-dur-micro),border-color var(--nv-dur-micro);}
.nv-me-libbox:is(:hover,:focus-within,[data-open]) .nv-me-libbox-hit:enabled { background:var(--nv-hover); }
.nv-me-libbox-hit:disabled { cursor:default; color:var(--nv-secondary-text); }
.nv-me-folder {display:grid; place-items:center; border-radius:var(--nv-corner-tool);
  color:var(--nv-accent-ink); background:var(--nv-accent-soft); width:36px; height:36px; flex:none;}
.nv-me-libbox-hit:disabled .nv-me-folder {color:var(--nv-warn); background:var(--nv-pane);}
.nv-me-libbox-hit[aria-current=true] {border-color:color-mix(in srgb,var(--nv-accent) 66%,var(--nv-divider));}
.nv-me-libbody {display:grid; gap:4px; min-width:0;}
.nv-me-libbody strong,.nv-me-libbody small {white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nv-me-libbody strong {font-size:14px; line-height:20px;font-weight:600;}
.nv-me-libbody small {font-size:12px;line-height:17px;color:var(--nv-secondary-text);}
.nv-me-libbox .nv-me-tools {position:absolute;top:12px;right:12px;}
.nv-me-tools [data-action=more] {color:var(--nv-secondary-text);}
.nv-me-libbox [data-action=more][aria-expanded=true]{background:var(--nv-accent-soft);color:var(--nv-accent-ink);}
.nv-me-deleteerror { margin-top: 8px; color: var(--nv-danger); }
`
