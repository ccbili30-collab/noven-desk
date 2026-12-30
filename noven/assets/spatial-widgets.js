/* [设计意图] Render project hall, theme cards, folder drawer and actual work covers. Promotion and uploads belong to the host window. */
(() => {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const img = (url) => typeof url === 'string' && (/^api\/noven-(?:frame|cards|assets|spatial\/media)\?/.test(url) || /^\/(?![/\\])/.test(url) || /^data:image\//i.test(url)) ? `<img src="${esc(url)}" alt="" loading="lazy">` : '';
  const style = document.createElement('style');
  style.textContent = `
    :root { --bg: var(--nv-desk); }
    .stage-wrap.is-project-home { --bg: var(--nv-bg-hall-color, var(--nv-desk)); background-color: var(--bg); background-image: var(--nv-bg-hall-image); background-size: var(--nv-bg-hall-size); background-position: var(--nv-bg-hall-pos); background-attachment: local; }
    .skyline { height: 280px; }
    .skyline-art { right: 28px; bottom: 26px; width: min(720px, 84%); height: 82%; }
    .masthead { bottom: 52px; }
    .desktop-shell { margin-top: -22px; background: transparent; }
    .desktop-shell::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 60px; border-radius: 17px 17px 0 0; background: linear-gradient(180deg, var(--bg) 0%, var(--bg) 56%, transparent 100%); pointer-events: none; z-index: 0; }
    .stage-wrap.is-project-home .desktop-shell::before { display: none; }
    .sticker img, .free-layer img, .fd-item img { -webkit-user-drag: none; user-select: none; pointer-events: none; }
    .st-ext { display:inline-flex; align-items:center; height:16px; padding:0 5px; border-radius:5px; background:var(--sf-s); color:var(--t3); font:600 9.5px/1 ui-monospace,Menlo,monospace; letter-spacing:.03em; text-transform:uppercase; opacity:0; transition:opacity var(--nv-dur-fast); flex:none; pointer-events:none; }
    .sticker:hover .st-ext,.sticker.is-selected .st-ext { opacity:.84; }
    .stage-wrap.is-project-home:not(.is-empty-hall) .skyline { display:none !important; }
    .stage-wrap.is-project-home .desktop-shell { margin-top:0; border-radius:0; background:transparent; box-shadow:none; max-width:1360px; margin-left:auto; margin-right:auto; padding:0 20px; }
    .stage-wrap.is-project-home #capsules, .stage-wrap.is-project-home .orb-wrap { display:none !important; }
    .stage-wrap.is-project-home .desktop { padding:10px 4px 64px; }
    .stage-wrap.is-project-home:not(.is-empty-hall) .desktop.fit-room {
      --inset:max(0px, calc((100dvh - var(--nv-bar-height, 44px) - 84px - var(--content-rows)) / 2));
      padding-block-start:calc(10px + var(--inset));
    }
    .stage-wrap.is-empty-hall { overflow-y:auto; }
    html[data-noven-background] .stage-wrap, html[data-noven-background] .stage-wrap.is-project-home, html[data-noven-background] .stage-wrap.is-empty-hall { background: transparent !important; background-image: none !important; }
    .stage-wrap.is-empty-hall > .skyline { display:block !important; position:fixed; top:0; left:0; right:0; height:0 !important; overflow:visible !important; z-index:30; pointer-events:none; background:transparent; }
    .stage-wrap.is-empty-hall > .skyline > :not(.search-wrap) { display:none !important; }
    .stage-wrap.is-empty-hall .search-wrap { position:fixed; top:14px; left:50%; right:auto; transform:translateX(-50%); width:auto; height:32px; z-index:30; pointer-events:none; }
    .stage-wrap.is-empty-hall .crumbs { display:none !important; }
    .stage-wrap.is-empty-hall .search-cap { opacity:1; height:32px; width:272px; min-width:240px; background:color-mix(in srgb,var(--sf) 84%,transparent); border:1px solid color-mix(in srgb,var(--t1) 8%,transparent); color:var(--t2); box-shadow:none; pointer-events:auto; }
    .stage-wrap.is-empty-hall .search-cap:hover, .stage-wrap.is-empty-hall .search-cap:focus-within { background:var(--sf); border-color:var(--mint-r); color:var(--t1); }
    .stage-wrap.is-empty-hall > .desktop-shell { position:fixed; top:0; left:0; right:0; height:0; margin:0; padding:0; max-width:none; pointer-events:none; z-index:35; }
    .stage-wrap.is-empty-hall > .desktop-shell > .desktop { display:none !important; }
    .stage-wrap.is-empty-hall .spoke-sticky { position:fixed; top:14px; right:20px; z-index:35; padding:0; background:transparent; pointer-events:none; transition:right var(--nv-dur-panel) var(--es); }
    .stage-wrap.is-empty-hall .spoke { height:32px; justify-content:flex-end; }
    .stage-wrap.is-empty-hall .spoke > :not(.trash-btn) { display:none !important; }
    .stage-wrap.is-empty-hall .spoke #desk-actions:has([data-noven-tree]) {display:flex!important;pointer-events:auto;position:fixed;left:10px;top:14px;}
    .stage-wrap.is-empty-hall #desk-actions .nv-action:not([data-noven-tree]) {display:none;}
    .stage-wrap.is-empty-hall:has([data-noven-tree]) .search-cap {width:min(calc(100vw - 98px),272px);min-width:0;}
    .stage-wrap.is-empty-hall .trash-btn { pointer-events:auto; width:30px; height:30px; color:var(--t2); }
    .stage-wrap.is-empty-hall .trash-btn svg { width:16px; height:16px; }
    .eh-stage {position:relative;z-index:2;min-height:100vh;display:grid;place-items:center;padding:116px clamp(14px,4vw,55px) 82px;}
    .hall-starter {width:min(100%,704px);min-width:0;text-align:center;isolation:isolate;}
    .eh-head {position:absolute;inset:60px clamp(18px,4vw,46px) auto;display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;}
    .eh-title {margin:0;min-width:0;font:600 22px/1.25 var(--f-sans);color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:-.018em;}
    .hs-fan {position:relative;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:clamp(6px,1.8vw,14px);row-gap:clamp(16px,4vh,28px);align-items:center;margin:auto;}
    .hs-pick:nth-child(2) {grid-area:1/1/2/5;rotate:-3deg;}
    .hs-pick:nth-child(3) {grid-area:1/9/2/13;rotate:3deg;}
    .hall-id {display:flex;align-items:baseline;flex:1;gap:8px;min-width:0;}
    .hall-title {margin:0;font:650 clamp(17px,4vw,22px)/1.25 var(--f-disp,var(--f-sans));color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .hs-pick {appearance:none;cursor:pointer;border:0;outline:none;background:none;display:flex;padding:0;min-width:0;position:relative;grid-column:span 3;
      height:clamp(70px,min(17vw,14vh),110px);
      animation:nv-unfold var(--nv-dur-expand) var(--nv-ease-out) backwards;animation-delay:calc(var(--fan-delay,var(--nv-dur-lead)) + var(--index)*var(--nv-dur-stagger));}
    .hs-pick:nth-child(2),.hs-pick:nth-child(3) {height:clamp(112px,min(32vw,24vh),202px);margin-inline:6%;margin-top:12px;}
    .hs-card {pointer-events:none;position:relative;display:flex;align-items:stretch;gap:6px;flex-direction:column-reverse;min-width:0;flex:1;
      padding:clamp(8px,2.5vw,22px);border:1px solid var(--nv-divider);background:color-mix(in srgb,var(--sf) 79%,transparent);
      border-radius:var(--nv-radius-lg);box-shadow:0 6px 18px color-mix(in srgb,var(--t1) 3%,transparent);
      transition:background-color var(--nv-dur-panel),box-shadow var(--nv-dur-panel),border-color var(--nv-dur-panel),transform var(--nv-dur-panel) var(--sp);}
    .hs-pick:nth-child(n+4) .hs-card {background:transparent;box-shadow:none;padding:7px;border-color:transparent;}
    .hs-pick:is(:hover,:focus-visible) .hs-card,.hs-pick[data-on-top] .hs-card {transform:translateY(-4px);border-color:var(--mint-r);background:var(--sf);box-shadow:var(--sh-lf);}
    .hs-pick:focus-visible .hs-card {outline:2px solid var(--mint);outline-offset:2px;}
    .hs-pick:active .hs-card {transform:scale(.96);}
    .hs-pick[data-on-top] .hs-card .hs-svg {opacity:0;}
    .hs-thumb {min-height:0;flex:1;display:grid;place-items:center;position:relative;}
    .hs-svg {width:100%;height:100%;min-height:0;max-height:136px;object-fit:contain;opacity:.88;transition:opacity var(--nv-dur-switch),transform var(--nv-dur-panel) var(--es);}
    .hs-pick:is(:hover,:focus-visible) .hs-svg {opacity:1;transform:scale(1.05);}
    .hs-card strong {color:var(--t2);font:550 14px/1.4 var(--f-sans);overflow-wrap:anywhere;}
    .hs-pick:nth-child(n+4) strong {font-size:13px;}
    .hs-pick .hs-thumb .hs-svg {opacity:.6;}
    .hs-pick:is(:hover,:focus-visible) strong {color:var(--t1);}
    .hs-pick:is(:hover,:focus-visible):not([data-on-top]) .hs-svg {opacity:1;}
    .hs-pick[data-hs-act=blank] {grid-area:1/5/2/9;z-index:1;height:clamp(150px,min(43vw,33vh),265px);}
    .hs-pick[data-hs-act=blank] .hs-card {background:var(--sf);padding:clamp(11px,4vw,30px);box-shadow:0 7px 22px color-mix(in srgb,var(--t1) 5%,transparent);}
    .hs-pick[data-hs-act=blank] strong {font-weight:600;font-size:15px;color:var(--t1);}
    .hs-card small {position:absolute;width:100%;left:0;bottom:7px;color:var(--t2);font-size:12px;line-height:1.5;opacity:0;transition:opacity var(--nv-dur-panel);}
    .hs-blank {display:grid;place-items:center;color:var(--mint);transition:transform var(--nv-dur-glide) var(--sp);}
    .hs-blank svg {width:clamp(38px,11vw,64px);height:auto;stroke-width:.85;}
    .hs-pick:is(:hover,:focus-visible) .hs-blank {transform:translateY(-4px) scale(1.06);}
    .hs-pick[data-hs-act=files] .hs-card {border-style:dashed;}
    .hs-preview {display:grid;position:absolute;inset:4px;gap:4px;background:var(--sf);animation:nv-sample-in var(--nv-dur-panel) var(--es) both;}
    .hs-preview span {border:1px solid var(--nv-divider);border-radius:6px;background:var(--nv-accent-soft);display:grid;place-items:center;color:var(--nv-accent-ink);min-width:0;overflow:hidden;font-size:10px;}
    .hs-preview span:nth-child(2n) {background:var(--nv-pane);}
    .hs-description {position:absolute;top:calc(100% + 14px);left:0;right:0;background:transparent;pointer-events:none;color:var(--t2);font-size:13px;}
    @keyframes nv-unfold {from{opacity:0;transform:translate(var(--ox,0),var(--oy,0)) scale(.7) rotate(-5deg)}}
    @keyframes nv-sample-in {from{opacity:0;transform:scale(.92)}}
    @media(max-width:735px){
      .stage-wrap.is-empty-hall .search-cap {min-width:0;width:min(calc(100vw - 60px),260px);}
      .hs-pick:nth-child(n+4) strong {font-size:12px;}
      .hs-pick:nth-child(n+4) .hs-card {padding-inline:1px;}
      .hs-pick:nth-child(2),.hs-pick:nth-child(3) {margin-inline:4%;}
    }
    @media(max-width:370px){
      .hs-pick:nth-child(n+4) {grid-column:span 6;}
      .eh-head {inset-inline:14px;}
      .eh-title {font-size:18px;}
      .hs-pick[data-hs-act=blank] strong {font-size:13px;}
    }
    @media(prefers-reduced-motion:reduce){.hs-pick,.hs-preview {animation:none}.hs-card,.hs-blank,.hs-svg{transition:none}}
    .sticker.is-theme-card { padding:0; border:0 !important; background:transparent; }
    .sticker.is-theme-card:hover { border:0 !important; box-shadow:var(--sh-lf); }
    .sticker.is-theme-card .st-head { position:absolute; top:8px; right:8px; left:auto; z-index:4; padding:0; gap:4px; cursor:grab; }
    .sticker.is-theme-card .st-tw,.sticker.is-theme-card .folder-count { display:none !important; }
    .sticker.is-theme-card .st-more { background:color-mix(in srgb,var(--sf) 78%,transparent); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); color:var(--t1); box-shadow:var(--sh-pl); }
    .sticker.is-theme-card:hover .st-more { opacity:1; }
    .sticker.is-theme-card .st-body { padding:0; }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) { padding:0; }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .st-head { position:absolute; top:0; left:0; right:0; z-index:5; padding:8px 10px 14px; border-radius:var(--r-xl) var(--r-xl) 0 0; background:linear-gradient(180deg, color-mix(in srgb, var(--nv-photo-shade) 48%, transparent) 0%, transparent 100%); opacity:0; transition:opacity var(--nv-dur-switch) var(--es); }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)):is(:hover,:focus-within) .st-head { opacity:1; }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .st-title { color:var(--nv-photo-paper); text-shadow:0 1px 6px color-mix(in srgb, var(--nv-photo-shade) 45%, transparent); }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .st-ext { background:color-mix(in srgb, var(--nv-photo-paper) 22%, transparent); color:var(--nv-photo-paper); }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .st-more { color:color-mix(in srgb, var(--nv-photo-paper) 92%, transparent); opacity:1; }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .st-more:hover { background:color-mix(in srgb, var(--nv-photo-paper) 20%, transparent); color:var(--nv-photo-paper); }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .st-body { padding:0; }
    .sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .ref-card,.sticker.is-media-card:not(.is-live):not(:has(.html-static-frame,.st-media,.html-cover-art)) .html-thumb { border-radius:0; border:0; }
    .sticker.is-folder.folder-drop-hot { border-color:var(--mint) !important; box-shadow:0 0 0 3px var(--mint-r),var(--sh-lf) !important; transform:scale(1.025); }
    .sticker.is-folder.folder-drop-reject { border-color:var(--red) !important; box-shadow:0 0 0 2px var(--red-s) !important; }
    .tc-card { position:relative; width:100%; height:100%; border-radius:var(--r-xl); overflow:hidden; background:radial-gradient(ellipse 68% 90% at 76% 36%, color-mix(in srgb,var(--mint) 11%,transparent), transparent 72%), var(--sf); display:flex; align-items:flex-end; padding:18px 20px; cursor:pointer; }
    .tc-card > img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transition:transform var(--nv-dur-expand) var(--es); }
    .sticker.is-theme-card:hover .tc-card > img { transform:scale(1.03); }
    .tc-art { position:absolute; right:10px; bottom:4px; width:82%; height:84%; pointer-events:none; background-color:color-mix(in srgb,var(--t1) 74%,var(--mint-d)); opacity:.32; -webkit-mask-size:contain; mask-size:contain; -webkit-mask-repeat:no-repeat; mask-repeat:no-repeat; -webkit-mask-position:right bottom; mask-position:right bottom; transition:transform var(--nv-dur-expand) var(--es), opacity var(--nv-dur-lift); }
    .sticker.is-theme-card:hover .tc-art { opacity:.42; transform:scale(1.03); }
    .tc-scrim { position:absolute; inset:0; pointer-events:none; background:linear-gradient(180deg, transparent 36%, color-mix(in srgb, var(--nv-photo-shade) 58%, transparent) 100%); }
    .tc-masthead { position:relative; z-index:2; display:flex; align-items:center; gap:10px; min-width:0; max-width:100%; }
    .tc-av { width:34px; height:34px; border-radius:10px; object-fit:cover; flex:none; border:1.5px solid color-mix(in srgb, var(--nv-photo-paper) 72%, transparent); box-shadow:0 4px 12px color-mix(in srgb, var(--nv-photo-shade) 26%, transparent); }
    .tc-title,.tc-masthead .st-in { margin:0; font:650 20px/1.2 var(--f-disp,var(--f-sans)); letter-spacing:.03em; color:var(--t1); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .tc-card.has-img .tc-title { color:var(--nv-photo-paper); text-shadow:0 2px 12px color-mix(in srgb, var(--nv-photo-shade) 42%, transparent); }
    .fd-backdrop { position:fixed; inset:0; z-index:148; display:none; place-items:center; padding:24px; background:color-mix(in srgb,var(--t1) 14%,transparent); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); }
    .fd-backdrop.open { display:grid; animation:fd-fade var(--nv-dur-ui) var(--nv-ease-out); }
    @keyframes fd-fade { from { opacity:0; } to { opacity:1; } }
    @keyframes fd-pop { from { opacity:0; transform:scale(.92) translateY(8px); } to { opacity:1; transform:scale(1) translateY(0); } }
    .fd-drawer { width:min(540px,92vw); max-height:min(74vh,560px); border-radius:26px; background:var(--sf); border:1px solid var(--hl-h); box-shadow:var(--sh-lf); display:flex; flex-direction:column; overflow:hidden; animation:fd-pop var(--nv-dur-ui) var(--sp); }
    .fd-head { display:flex; align-items:center; gap:var(--nv-corner-tool); min-height:var(--nv-modal-heading); padding-inline:var(--nv-tool-edge); border-bottom:1px solid var(--hl); }
    .fd-head [hidden] {display:none;}
    .fd-head:has(#fd-back:not([hidden])) .fd-ic {display:none;}
    @media(prefers-reduced-motion:reduce){.fd-backdrop.open,.fd-backdrop .fd-drawer {animation:none;}}
    .fd-ic { display:grid; place-items:center; flex:none; }
    .fd-ic svg { width:var(--nv-icon);height:var(--nv-icon); color:var(--mint-d); }
    .fd-title { font:var(--nv-heading); color:var(--t1); outline:none; border-radius:var(--nv-corner-inline); padding:2px 4px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .fd-title[contenteditable="true"] { background:var(--sf-s); box-shadow:0 0 0 2px var(--mint-r); }
    .fd-count { font:500 12px var(--f-sans); color:var(--t2); flex:none; }
    .fd-head-acts { margin-left:auto; display:flex; align-items:center; gap:var(--nv-tool-gap); flex:none; }
    .fd-body { padding:16px 18px; overflow-y:auto; flex:1; }
    .fd-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
    .fd-item { display:flex; flex-direction:column; align-items:center; gap:8px; padding:12px 10px; border-radius:16px; border:1px solid var(--hl); background:var(--sf-s); color:var(--t1); cursor:grab; user-select:none; text-align:center; transition:border-color var(--nv-dur-micro),background var(--nv-dur-micro); }
    .fd-item:hover { border-color:var(--mint); background:var(--sf); }
    .fd-item-ic { width:56px; height:56px; border-radius:14px; background:var(--sf); border:1px solid var(--hl); display:grid; place-items:center; overflow:hidden; }
    .fd-item-ic img { width:100%; height:100%; object-fit:cover; }
    .fd-item-ic svg { width:24px; height:24px; color:var(--t2); }
    .fd-label { width:100%; font:var(--nv-label); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    #pr-options { display:grid; gap:8px; }
    #pr-error { color:var(--t2); overflow-wrap:anywhere; }
    #pr-error:empty { display:none; }
    #pr-confirm:disabled { opacity:.65; cursor:progress; }
    .unavailable-link { display:flex; align-items:center; justify-content:center; flex-direction:column; flex:1; min-width:0; padding:8px; gap:10px; background:var(--sf-s); border-radius:10px; color:var(--t2); text-align:center; font:500 12px var(--f-sans); overflow:auto; }
    .unavailable-link div { display:flex; gap:6px; flex-wrap:wrap; justify-content:center; }
    .sw-board-empty .nv-action {min-width:72px;min-height:72px;pointer-events:auto;touch-action:none;border-radius:var(--nv-radius-lg);color:var(--nv-accent);background:var(--nv-surface);border:1px dashed color-mix(in srgb,var(--nv-accent) 55%,transparent);}
    .sw-board-empty .nv-action:hover:enabled {background:var(--nv-accent-soft);border-color:var(--nv-accent);}
    .sw-board-empty .nv-action svg {width:26px;height:26px;}
    .sw-board-empty { position:absolute; inset:clamp(72px,17vh,168px) 0 auto; display:grid; justify-items:center; gap:12px; pointer-events:none; }
  `;
  document.head.append(style);

  const { icon,fileIconName,splitFileTitle,button: makeButton,item: makeItem,composition,scaledImage,sky,starterImage } = window.parent.__NOVEN_SPATIAL_RUNTIME__;
  const folderGlyph = item => icon(item.kind === 'folder' ? 'folder' : fileIconName(item.path || item.title));
  const emptyFolder = s => `<div class="fc-empty" role="img" aria-label="${esc(s.folderEmptyHint || '')}">${icon('folder')}</div>`;
  window.__NOVEN_DISPLAY_TITLE__ = (s) => splitFileTitle(s?.title || '', !s?.displayTitle && !s?.folderPath && (s?.entityKind === 'workspace.doc' || Boolean(s?.path)));

  window.__NOVEN_COMPRESS_MEDIA__ = (url,edge,quality,done) =>
    scaledImage(url,edge,quality).then(done,()=>done(url));
  let latestCopy = {};
  const copyOf = (key, fallback = '') => (latestCopy && typeof latestCopy[key] === 'string' ? latestCopy[key] : fallback);

  // Project hall. Existing projects and the empty starter share one template catalog.
  const hallPresets = () => (latestCopy?.officialThemes || []).map(item=>({
    ...item,art:`<img class="hs-svg" alt="" src="${esc(starterImage(item.artwork))}">`
  }));
  // Keep the six controls in document order. The arc is only a visual transform.
  const filesArt = '<svg class="hs-svg" viewBox="0 0 180 160" fill="none" stroke="var(--t2)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<g opacity=".5" transform="rotate(-5 72 74)"><rect x="33" y="28" width="76" height="96" rx="10"/><path d="M49 55h43M49 71h35M49 87h26"/></g>'
    + '<g transform="rotate(6 113 90)"><rect x="77" y="50" width="70" height="82" rx="11" fill="var(--sf)"/><path d="M112 111V74m-13 13 13-13 13 13" stroke="var(--mint)" stroke-width="2.4"/></g></svg>';
  const starterCards = presets => {
    const cards = [{act:'blank',title:copyOf('hallBlank'),art:'<span class="hs-blank">'+icon('note')+'</span>'},...presets,{act:'files',title:copyOf('hallFiles'),art:filesArt}];
    return cards.map(({ id, act, title, art }, index) => {
      const button=makeItem(document,title);
      button.classList.add('hs-pick');
      if(id)button.dataset.hsPreset=id;
      else button.dataset.hsAct=act;
      button.style.setProperty('--index',index);
      button.innerHTML='<span class="hs-card">'+(act==='blank'?'<small>'+esc(copyOf('hallBlankHint'))+'</small>':'')+'<strong>'+esc(title)+'</strong><span class="hs-thumb">'+art+'</span></span>';
      return button.outerHTML;
    }).join('') + '<span class="hs-description" role="status"></span>';
  };

  // A visit only reads the same section geometry and names used by the chosen starter.
  let disposeStarterFan = null;
  const mountStarterFan = fan => {
    disposeStarterFan?.();
    if(!fan)return;
    const notes=fan.querySelector('.hs-description');
    const controller=new AbortController();
    const options={signal:controller.signal};
    const picks=[...fan.querySelectorAll('.hs-pick')];
    // Read the settled grid once. Animated rectangles already include the previous card's transform.
    const cells=picks.map(card=>({card,x:card.offsetLeft+card.offsetWidth/2,y:card.offsetTop+card.offsetHeight/2}));
    const source=cells[0];
    let timer, current;
    function leave(){
      clearTimeout(timer);
      notes.textContent='';
      if(current){
        current.querySelector('.hs-preview')?.remove();
        current.removeAttribute('data-on-top');
        current=null;
      }
    }
    function peek(card){
      if(current===card)return;
      leave();
      if (card.dataset.hsAct==='blank') {notes.textContent=copyOf('hallBlankHint');return;}
      const preset=latestCopy.officialThemes.find(item=>item.id===card.dataset.hsPreset);
      if(!preset)return;
      current=card;
      notes.textContent=preset.desc;
      timer=setTimeout(()=>{
        if(!card.isConnected||current!==card||!preset.sample?.length)return;
        card.dataset.onTop='';
        const view=document.createElement('span');
        view.className='hs-preview';
        view.setAttribute('aria-hidden','true');
        const rows=Math.max(...preset.sample.map(item=>item.row+item.h));
        view.style.gridTemplate='repeat('+rows+', minmax(0,1fr)) / repeat(12,minmax(0,1fr))';
        view.style.gap='1px';
        for(const tile of preset.sample){
          const cell=document.createElement('span');
          cell.style.gridArea=[tile.row+1,tile.col+1,tile.row+tile.h+1,tile.col+tile.w+1].join('/');
          if(tile.w>=5 && tile.h>=2)cell.textContent=tile.name;
          view.append(cell);
        }
        card.querySelector('.hs-thumb').append(view);
      },420);
    }
    for(const {card,x,y} of cells){
      card.style.setProperty('--ox','calc(var(--fan-x,'+source.x+'px) - '+x+'px)');
      card.style.setProperty('--oy','calc(var(--fan-y,'+source.y+'px) - '+y+'px)');
      card.addEventListener('pointerenter',()=>peek(card),options);
      card.addEventListener('pointerleave',leave,options);
      card.addEventListener('focus',()=>peek(card),options);
      card.addEventListener('blur',leave,options);
    }
    window.addEventListener('blur',leave,options);
    document.addEventListener('keydown',e=>{if(e.key==='Escape')leave()},options);
    disposeStarterFan=()=>{controller.abort();leave()};
  };

  const hallMarkup = new WeakMap();
  const renderHall = (node, markup) => {
    if (hallMarkup.get(node) === markup) return;
    node.innerHTML = markup;
    hallMarkup.set(node, markup);
  };
  window.__NOVEN_SYNC_HALL__ = payload => {
    if (payload && payload.uiCopy) latestCopy = payload.uiCopy;
    const wrap = document.getElementById('stage-wrap');
    const spoke = document.getElementById('spoke');
    const board = document.getElementById('grid-board');
    const mhCopy = document.getElementById('mh-copy');
    if (!wrap || !spoke) return;
    const isFolder = payload?.viewMode === 'folder-desk';
    const isHall = isFolder || payload?.viewMode === 'project-home';
    const isEmpty = isHall && payload?.isEmptyHall && !payload.skipStarter;
    wrap.classList.toggle('is-project-home', isHall);
    wrap.classList.toggle('is-empty-hall', isEmpty);
    if (isEmpty && wrap.classList.contains('sky-peek')) wrap.classList.remove('sky-peek');
    let hallId = document.getElementById('hall-id');
    let emptyStage = document.getElementById('empty-hall-stage');
    let starter = document.getElementById('hall-starter');
    if (!isHall) {
      if (disposeStarterFan) { disposeStarterFan(); disposeStarterFan = null; }
      if (hallId) hallId.remove();
      if (emptyStage) emptyStage.remove();
      if (starter) starter.remove();
      return;
    }
    if (!hallId) {
      hallId = document.createElement('div');
      hallId.id = 'hall-id';
      hallId.className = 'hall-id';
      spoke.prepend(hallId);
    }
    renderHall(hallId, isFolder ? '<nav id="folder-path"></nav>' : `<h1 class="hall-title">${esc(payload.title || '')}</h1>`);
    if (isEmpty && board) {
      if (!emptyStage) {
        emptyStage = document.createElement('div');
        emptyStage.id = 'empty-hall-stage';
        emptyStage.className = 'eh-stage';
        wrap.append(emptyStage);
      }
      if (!starter || starter.parentElement !== emptyStage) {
        if (starter) starter.remove();
        starter = document.createElement('section');
        starter.id = 'hall-starter';
        starter.className = 'hall-starter';
        emptyStage.append(starter);
      }
      const presets = hallPresets();
      const nextMarkup = `<header class="eh-head">
        <h1 class="eh-title" title="${esc(payload.title)}">${esc(payload.title)}</h1>
      </header>
        <div class="hs-fan">${starterCards(presets)}</div>`;
      const changed = hallMarkup.get(starter) !== nextMarkup;
      renderHall(starter, nextMarkup);
      if (changed || !disposeStarterFan) mountStarterFan(starter.querySelector('.hs-fan'));
      starter.onclick = ev => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        const id=btn.dataset.hsPreset||btn.dataset.hsAct;
        if(id)postAction({kind:'starter',id,capId:getActiveCapId()});
      };
    } else {
      if (disposeStarterFan) { disposeStarterFan(); disposeStarterFan = null; }
      if (emptyStage) emptyStage.remove();
      if (starter) starter.remove();
    }
  };

  window.__NOVEN_SYNC_EMPTY__ = (board, tiles, copy, canCenter, stride, gap) => {
    if (!board) return;
    const count = tiles.length;
    // Center the occupied rows, excluding the spare rows reserved for dragging. Preserve intentional leading space.
    let bottom = 0, first = Infinity;
    for (const tile of tiles) {
      first = Math.min(first, tile.row);
      bottom = Math.max(bottom, tile.row + tile.h);
    }
    const available = innerHeight - (document.getElementById('spoke')?.offsetHeight || 44) - 84;
    // A partial row of spare space belongs to the grid. Avoid shifting a full desk on minor changes.
    const spread = canCenter && first === 0 && bottom > 0 && available - (bottom * stride - gap) >= 2 * stride;
    const desktop = document.getElementById('desktop');
    desktop.classList.toggle('fit-room', spread);
    if (spread) desktop.style.setProperty('--content-rows', (bottom * stride - gap) + 'px');
    else desktop.style.removeProperty('--content-rows');
    let el = board.querySelector('.sw-board-empty');
    // The hint never takes a grid slot or blocks an empty cell.
    if (count > 0 || document.getElementById('hall-starter')) { if (el) el.remove(); return; }
    if (!copy || !copy.title) return;
    if (!el) {
      el = document.createElement('div');
      el.className = 'sw-board-empty sw-be-acts';
      board.append(el);
    }
    el.setAttribute('aria-label', copy.title);
    if(!el.firstElementChild){
      const add=makeButton(document,'addSticker',copy.action);
      add.dataset.hit='36';
      add.setAttribute('aria-description',copy.hint);
      add.onclick=()=>requestCreation({col:0,row:0});
      bindStickerPull(add,add.onclick);
      el.append(add);
    }
  };

  window.__NOVEN_RENDER_FOLDER__ = (s, cover) => {
    const coverImg = img(cover);
    if (s.isTheme) {
      const av = s.avatarUrl ? `<img class="tc-av" src="${esc(s.avatarUrl)}" alt="" loading="lazy">` : '';
      const masthead = `<div class="tc-masthead">${av}<h3 class="tc-title">${esc(s.title || '')}</h3></div>`;
      if (coverImg) return `<div class="tc-card has-img">${coverImg}<div class="tc-scrim"></div>${masthead}</div>`;
      const art = sky();
      return `<div class="tc-card"><div class="tc-art" style="-webkit-mask-image:url('${esc(art)}');mask-image:url('${esc(art)}')"></div>${masthead}</div>`;
    }
    if (coverImg) return `<div class="fc-cover">${coverImg}</div>`;
    if (!s.folderEntries?.length) return emptyFolder(s);
    const glyph = s.folderEntries.length === 1 ? folderGlyph(s.folderEntries[0]) : icon('folder');
    return `<div class="fc-tray">${glyph}</div>`;
  };

  // 3. Phone-Style Folder Drawer Overlay (in-place multi-level navigation, never skips 1-file folders, drag-out onto desk/spoke & inline rename)
  let drawerEl = null;
  let drawerStack = [];
  let refreshDrawer;
  let releaseDrawer, drawerOrigin;
  const composing = composition(document);
  const closeDrawer = () => {
    releaseDrawer?.(); releaseDrawer = refreshDrawer = null; drawerStack = [];
    if (!drawerEl?.classList.contains('open')) return;
    const inside = drawerEl.contains(document.activeElement);
    drawerEl.classList.remove('open');
    if (inside && drawerOrigin?.isConnected) drawerOrigin.focus({preventScroll:true});
    drawerOrigin = null;
  };
  window.__NOVEN_CLOSE_DRAWER__ = closeDrawer;
  window.__NOVEN_SYNC_DRAWER__ = update => refreshDrawer?.(update);

  window.__NOVEN_OPEN_FOLDER__ = (s, postAction, opts = {}) => {
    if (!opts.keepStack) drawerStack = [];
    if (!drawerEl?.classList.contains('open')) drawerOrigin = document.activeElement;
    if (!drawerEl) {
      drawerEl = document.createElement('div');
      drawerEl.id = 'folder-drawer-bg';
      drawerEl.className = 'fd-backdrop';
      drawerEl.innerHTML = `<section class="fd-drawer" role="dialog" aria-labelledby="fd-title" aria-modal="true">
        <header class="fd-head"><span class="fd-ic">${icon('folder')}</span><span class="fd-title" id="fd-title"></span>
          <span class="fd-count" id="fd-count"></span><div class="fd-head-acts" id="fd-acts"></div>
        </header><div class="fd-body" id="fd-body"></div></section>`;
      const back = makeButton(document,'back');
      back.id='fd-back';
      drawerEl.querySelector('header').prepend(back);
      drawerEl.addEventListener('keydown',ev=>{
        if (ev.key==='F2' && !ev.target.isContentEditable) {
          ev.preventDefault();
          drawerEl.querySelector('#fd-title').ondblclick();
        }
        if (ev.key!=='Tab') return;
        const buttons=Array.from(drawerEl.querySelectorAll('button:not([hidden]):not(:disabled)'));
        const first=buttons[0], last=buttons.at(-1);
        if (first && ev.target===(ev.shiftKey?first:last)) {
          ev.preventDefault();
          (ev.shiftKey?last:first).focus();
        }
      });
      drawerEl.addEventListener('click', (e) => { if (e.target === drawerEl) closeDrawer(); });
      document.body.append(drawerEl);
    }
    const entries = Array.isArray(s.folderEntries) ? s.folderEntries : [];
    const backEl = drawerEl.querySelector('#fd-back');
    const titleEl = drawerEl.querySelector('#fd-title');
    const countEl = drawerEl.querySelector('#fd-count');
    const actsEl = drawerEl.querySelector('#fd-acts');
    const bodyEl = drawerEl.querySelector('#fd-body');
    const wasFocused=drawerEl.contains(document.activeElement);
    const current=document.activeElement?.closest('.fd-item')?.dataset.key;
    const cardEl = drawerEl.querySelector('.fd-drawer');
    cardEl.dataset.folderPath = s.folderPath;
    cardEl.dataset.folderId = s.fileId || '';
    refreshDrawer = ({ path, fileId, fresh }) => {
      if (path !== s.folderPath || fileId !== s.fileId) return;
      if (!fresh || fresh.fileId !== fileId || fresh.isTheme) return closeDrawer();
      const moved = path !== fresh.folderPath;
      if (!moved && (titleEl.isContentEditable || (fresh.title === s.title && JSON.stringify(fresh.folderEntries) === JSON.stringify(entries)))) return;
      const top = bodyEl.scrollTop;
      const sameParent = path.split('/').slice(0,-1).join('/') === fresh.folderPath.split('/').slice(0,-1).join('/');
      window.__NOVEN_OPEN_FOLDER__(fresh, postAction, { ...opts, keepStack: sameParent, refresh: !moved });
      bodyEl.scrollTop = top;
    };

    const prevFolder = drawerStack.length ? drawerStack[drawerStack.length - 1] : null;
    if (backEl) {
      backEl.hidden = !prevFolder;
      if(prevFolder) backEl.setAttribute('aria-label',prevFolder.title || prevFolder.folderPath);
      backEl.onclick = prevFolder ? () => {
        const parent = drawerStack.pop();
        if (parent) postAction({ kind: 'peekFolder', folderPath: parent.folderPath, fileId: parent.fileId });
      } : null;
    }

    titleEl.textContent = s.title || s.folderPath || '';
    titleEl.contentEditable = 'false';
    titleEl.ondblclick = () => {
      if (titleEl.isContentEditable) return;
      const prev = titleEl.textContent || '';
      titleEl.contentEditable = 'true';
      titleEl.focus();
      const range = document.createRange(); range.selectNodeContents(titleEl);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      const finish = (save) => {
        titleEl.onblur = titleEl.onkeydown = null;
        titleEl.contentEditable = 'false';
        const next = save ? (titleEl.textContent || '').trim() : prev;
        // 真实目录确认改名后由同一份目录清单更新标题和动作地址。失败不能冒用另一个目录的名称。
        titleEl.textContent = prev;
        if (save && next && next !== prev && s.folderPath) postAction({ kind: 'renameFolder', folderPath: s.folderPath, fileId: s.fileId, name: next });
      };
      titleEl.onblur = () => finish(false);
      titleEl.onkeydown = ev => {
        ev.stopPropagation();
        if (composing.guards(ev)) return;
        if (ev.key==='Enter'||ev.key==='Escape') {
          ev.preventDefault();
          finish(ev.key==='Enter');
          bodyEl.querySelector('button')?.focus();
        }
      };
    };

    countEl.textContent = s.folderCountLabel || '';
    const close = makeButton(document,'close',copyOf('closeFolder'));
    close.onclick=closeDrawer;
    actsEl.replaceChildren(close);
    if(s.promoteThemeLabel){
      const promote = makeButton(document,'room',s.promoteThemeLabel,true);
      promote.onclick=()=>{
        closeDrawer();
        postAction({kind:'promoteFolderToTheme',folderPath:s.folderPath,fileId:s.fileId});
      };
      actsEl.prepend(promote);
    }
    bodyEl.innerHTML = entries.length ? '<div class="fd-grid"></div>' : emptyFolder(s);
    const grid=bodyEl.querySelector('.fd-grid');
    let focused;
    for(const entry of entries){
      const itemEl=makeItem(document,entry.title);
      itemEl.classList.add('fd-item');
      itemEl.title=entry.path;
      itemEl.dataset.key=entry.fileId||entry.path;
      itemEl.innerHTML=`<span class="fd-item-ic">${img(entry.previewUrl)||folderGlyph(entry)}</span><span class="fd-label">${esc(entry.caption)}</span>`;
      grid.append(itemEl);
      if(itemEl.dataset.key===current)focused=itemEl;
      if (entry.kind === 'folder' && entry.fileId) {
        itemEl.dataset.folderId = entry.fileId;
        itemEl.dataset.folderPath = entry.path;
      }
      let dragged=false;
      itemEl.onclick=ev=>{
        if (ev.detail && dragged) return;
        if (entry.kind === 'folder' && !entry.isTheme) drawerStack.push(s);
        else closeDrawer();
        if (entry.kind === 'folder') postAction({ kind: entry.isTheme ? 'drillDownFolder' : 'peekFolder', folderPath: entry.path, fileId: entry.fileId });
        else postAction({ kind:'openFocus',entityKind:'workspace.doc',path:entry.path,fileId:entry.fileId,title:entry.title });
      };
      itemEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        dragged=false;
        const sx = e.clientX, sy = e.clientY;
        const box = cardEl.getBoundingClientRect();
        let draggedOut = false;
        const onMove = (ev) => {
          if (draggedOut || ev.pointerId!==e.pointerId) return;
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return;
          dragged=true;
          const outside = ev.clientX < box.left - 8 || ev.clientX > box.right + 8 || ev.clientY < box.top - 8 || ev.clientY > box.bottom + 8;
          if (outside && opts.startDrag) {
            draggedOut = true;
            cleanup();
            closeDrawer();
            opts.startDrag({
              ev,
              sourceKind: 'sticker',
              entity: {
                id: entry.kind === 'folder' ? `dir-${entry.path}` : `file-${entry.path}`,
                title: entry.title, fileId: entry.fileId,
                ...(entry.kind === 'folder' ? { folderPath: entry.path, entityKind: 'folder.dir' } : { path: entry.path, entityKind: 'workspace.doc' }),
                fromDrawer: true,
              },
              initW: 260,
              initH: 170,
            });
          }
        };
        const onUp = ev => {
          if(ev.pointerId!==e.pointerId && ev.type!=='blur')return;
          cleanup();
          if (ev.type!=='pointerup'||!itemEl.contains(document.elementFromPoint(ev.clientX,ev.clientY)))dragged=true;
        };
        const cleanup = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onUp, true);
          window.removeEventListener('blur',onUp);
        };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onUp, true);
        window.addEventListener('blur',onUp);
      });
    }

    if (!opts.refresh) {
      releaseDrawer = () => postAction({ kind: 'drawer' });
      postAction({ kind: 'drawer', path: s.folderPath, fileId: s.fileId });
    }
    drawerEl.classList.add('open');
    if (!opts.refresh||wasFocused) (focused||grid?.firstElementChild||close).focus({preventScroll:true});
  };


  window.__NOVEN_MISSING_LINK__ = (held, unverified) => {
    const action = held ? 'restoreTrash' : 'retargetLink';
    const linkAction=(id,name)=>{
      const button=makeButton(document,name,copyOf(id),true);
      button.dataset.linkAction=id;
      return button.outerHTML;
    };
    return `<div class="unavailable-link"><span>${esc(copyOf(held ? 'heldLink' : unverified ? 'unverifiedLink' : 'missingLink'))}</span>
      <div>${linkAction(action,held?'restore':'retarget')}${linkAction('removeLink','remove')}</div></div>`;
  };

})();
