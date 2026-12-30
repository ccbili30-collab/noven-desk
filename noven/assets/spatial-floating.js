/**
 * [设计意图] 对照时移动原贴纸，换掉桌面专用的标题操作和缩放手柄。
 * 同一张贴纸只有一份正文、一个运行编号。换桌和放回不重载网页或丢失游玩进度。
 * 贴纸起落可改变位置，不能自动启动作品或让同名文件接管。关窗沿用原桌的停放规则。
 * 保留画布本身的指针交接与排列预演，不另设一套保存和播放入口。
 */
function cancelDock() {
  if (!armedId) return; armedId = preTarget = null;
  if (preSnap) { grid.restore(getStickers(), preSnap); preSnap = null; syncBoard(); }
  $('grid-board').classList.remove('grid-guides'); $('snap-ghost').classList.remove('show');
  document.querySelectorAll('.free-layer.dock-armed').forEach(e => e.classList.remove('dock-armed'));
}
function spawnFree(entity) {
  const source = originOf(entity);
  freeLayers = freeLayers.filter(f => f.originKey !== source.originKey);
  freeLayers.push({ ...entity, ...source, id: 'fl-' + crypto.randomUUID() });
  if (entity.kind === 'capsule') renderCaps();
  renderFree();
}
// 拖下工作台与主动悬浮拿起同一份原件。放回本房间只取消单列，跨房间摆放只加链接。
function liftDesk(cap) {
  if (!cap || cap.tail || !cap.fileId || !cap.folderPath || CAPS.length < 2 || isLifted(cap)) return;
  const wasActive = cap.active;
  if (wasActive) { cap.active = false; CAPS.find(item => item.tail).active = true; }
  return { kind: 'capsule', id: cap.id, title: cap.label, fileId: cap.fileId,
    folderPath: cap.folderPath, originCapsule: cap, wasActive };
}
function placeDesk(source, cap, rect) {
  if (!source.fileId || !cap || cap.folderPath === source.folderPath) return;
  if (source.originScope === currentScopeId && source.originCapsule) {
    postAction({ kind: 'setSpoke', fileId: source.fileId, folderPath: source.folderPath, connected: false });
  } else moveEntry(source, cap.id, cap.folderPath, rect);
}
function dockFreeLayer(fid, rect = null) {
  const i = freeLayers.findIndex(x => x.id === fid); if (i < 0) return;
  const [f] = freeLayers.splice(i, 1); cancelDock(); renderFree();
  const cap = CAPS.find(c => c.active);
  if (f.kind === 'capsule') {
    renderCaps();
    placeDesk(f, cap, rect);
  } else if (cap) {
    const existing = getStickers().find(x => entityKeyOf(x) === f.originKey);
    if (!existing) moveEntry(f, cap.id, currentViewMode === 'project-home' ? '' : cap.folderPath, rect);
    else if (rect) {
      const before = grid.remember(getStickers());
      Object.assign(existing, existing.locked ? { col: Math.min(rect.col, COLS - existing.w), row: rect.row } : rect);
      packLayout(existing.id); pushBoardUndo(before); scheduleSave();
    }
  }
  syncBoard();
}
// [设计意图] 拖到画布外和留在画布内只改变摆放位置。两处共用原件判断和刷新结果。
// 玻璃层保留可操作的原贴纸，窗口外只传递摘要。任何位置都不能按同名地址接管新作品。
function airPreview(tile) {
  const { originScope: scope, originCap: capId, originStickerId: stickerId, originKey } = originOf(tile);
  return { root: projectRootPath, scope, capId, stickerId, originKey, id: 'air:' + originKey,
    fileId: tile.fileId, isPortal: !!tile.isPortal, portalTarget: tile.portalTarget, url: tile.url,
    label: tile.displayTitle || tile.title, displayTitle: tile.displayTitle, path: tile.path, filePath: tile.path,
    folderPath: tile.folderPath, coverUrl: tile.illustration ? '' : projectArt(tile.coverUrl),
    excerpt: tile.illustration?.caption ?? tile.excerpt, subtitle: tile.subtitle,
    entityKind: tile.entityKind, sourceZoneId: 'canvas-grid' };
}
function refreshFree(lookup) {
  if (!freeLayers.length && !lookup) return;
  const entries = new Map();
  for (const [cap, rows] of Object.entries(stickersByCap)) {
    for (const tile of rows) entries.set(entityKeyOf(tile), { cap, tile });
  }
  function current(f) {
    const next = entries.get(f.originKey);
    if (next && f.kind !== 'capsule') {
      return { ...next.tile, originKey: f.originKey, originScope: currentScopeId,
        originCap: next.cap, originStickerId: next.tile.id };
    }
    if (!lookup) return f;
    const row = lookup(f);
    if (!row) return;
    if (row === true) return f;
    const id = (row.dir ? 'dir-' : 'file-') + row.path;
    if (f.kind === 'capsule') {
      const cap = CAPS.find(c => c.fileId === row.fileId);
      if (!cap && f.originScope === currentScopeId) return;
      f.originCapsule = cap || { ...f.originCapsule, id, label: row.title, folderPath: row.path };
    }
    if (f.isPortal) f.portalTarget = { ...f.portalTarget, id };
    else {
      f.originStickerId = id;
      if (row.dir) f.folderPath = row.path;
      else { f.path = row.path; f.subtitle = row.path; }
    }
    f.title = f.displayTitle || row.title;
    return f;
  }
  freeLayers = freeLayers.filter(f => {
    const next = current(f);
    if (!next) return false;
    if (next !== f) {
      const { x, y, id, kind, w, h } = f;
      // Preserve the object held by the pointer without carrying stale paths or media.
      for (const key of Object.keys(f)) delete f[key];
      Object.assign(f, next, { x, y, id, kind, w, h });
    }
    return true;
  });
  if (armedId && !freeLayers.some(f => f.id === armedId)) cancelDock();
  hostPhys()?.reconcileParked(projectRootPath, entity => {
    const next = current({ ...entity, originScope: entity.scope, originCap: entity.capId,
      originStickerId: entity.stickerId, title: entity.label });
    return next && airPreview(next);
  });
  renderFree();
}
// moveBefore keeps the embedded document alive. Older hosts can keep its fixed
// window in the board until it is released. Never append an already playing frame.
function attachSurface(parent, el) {
  if (!el.isConnected) ($('grid-board').moveBefore ? parent : $('grid-board')).appendChild(el);
  else if (el.parentElement !== parent) parent.moveBefore?.(el, null);
}

function takeSurface(f, tile) {
  const gridEl = tileEls.get(tile.id);
  const onBoard = gridEl && gridEl.dataset.ekey === f.originKey;
  const el = onBoard ? gridEl : window.__NOVEN_LIVE__?.resume(tile) || createStickerEl(tile);
  if (onBoard) tileEls.delete(tile.id);
  clearTimeout(el._morphT);
  el._dragged = false;
  el.dataset.fid = f.id;
  el.tabIndex = -1;
  el.classList.replace('sticker', 'free-layer');
  el.classList.remove('morph-in', 'morph-out', 'is-selected', 'settle-pop');
  const head = el.querySelector('.st-head');
  const corners = el.querySelectorAll('.corner');
  const body = el.querySelector('.st-body');
  const title = Object.assign(document.createElement('div'), { className: 'st-head' });
  title.innerHTML = '<span class="st-tw"><span class="st-title"></span><span class="portal-slot"></span></span><span class="folder-count" hidden></span>';
  if (isLiveHost) {
    const dock = actionButton(document,'dock');
    dock.classList.add('fl-dock-btn');
    dock.onclick = e => { e.stopPropagation(); dockFreeLayer(f.id); };
    title.appendChild(dock);
  }
  const close = actionButton(document,'close');
  close.classList.add('st-more');
  close.onclick = e => { e.stopPropagation(); discardFree(f.id); };
  title.appendChild(close);
  head.replaceWith(title);
  for (const corner of corners) corner.remove();
  el.insertAdjacentHTML('beforeend', IC.corners('data-fdir'));
  body.onclick = e => {
    if (el.dataset.runId || e.target.closest('button,input,a,video,audio') || !fileOf(f)) return;
    e.stopPropagation();
    openDocument(f);
  };
  bindFree(el, f.id);
  attachSurface($('free-root'), el);
  el._putBack = () => {
    if (!window.__NOVEN_LIVE__?.park(el)) { el.remove(); return; }
    delete el._putBack;
    delete el.dataset.fid;
    el.tabIndex = 0;
    body.onclick = null;
    body.removeAttribute('data-open-file');
    el.classList.replace('free-layer', 'sticker');
    el.classList.remove('dock-armed');
    title.replaceWith(head);
    for (const c of el.querySelectorAll('.corner')) c.remove();
    el.append(...corners);
    attachSurface($('grid-board'), el);
  };
  return el;
}

function renderFree() {
  const active = new Map(Array.from(document.querySelectorAll('.free-layer'), el => [el.dataset.fid, el]));
  for (const f of freeLayers) {
    const tile = { ...f, id: f.originStickerId };
    const el = active.get(f.id) || takeSurface(f, tile);
    active.delete(f.id);
    applyStickerContent(el, tile);
    el.querySelector('.st-body').toggleAttribute('data-open-file', !!fileOf(f));
    setRect(el, { left: f.x, top: f.y, width: f.w, height: f.h });
  }
  for (const el of active.values()) el._putBack();
}
function bindFree(el, fid) {
  el.querySelector('.st-head').addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const f = freeLayers.find(x => x.id === fid); if (!f) return; e.preventDefault();
    const sx = e.clientX, sy = e.clientY, ox = f.x, oy = f.y, z = snapZones(); let moved = false, handed = false;
    const stop = trackPointer(ev => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) { if (armedId === fid) cancelDock(); moved = true; el.classList.add('dragging'); $('trash-btn').classList.add('drag-reveal'); }
      if (!moved) return;
      if (handToHost(ev.clientX, ev.clientY, hostFr()) || zoneAt(z, ev.clientX, ev.clientY) !== 'canvas') {
        handed = true; el.classList.remove(`dragging`); stop(); freeLayers = freeLayers.filter(x => x.id !== fid); renderFree();
        startContinuousDrag({ ev, sourceKind: f.kind, entity: f, initW: f.w, initH: f.h }); return;
      }
      f.x = Math.max(0, Math.min(innerWidth - f.w, ox + ev.clientX - sx));
      f.y = Math.max(0, Math.min(innerHeight - 44, oy + ev.clientY - sy));
      el.style.left = f.x + 'px'; el.style.top = f.y + 'px';
    }, ev => {
      el.classList.remove('dragging'); $('trash-btn').classList.remove('drag-reveal');
      if (ev.type === 'pointercancel') { f.x = ox; f.y = oy; renderFree(); return; }
      if (handed || moved) return;
      const br = $('grid-board').getBoundingClientRect(), r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < br.left || cx > br.right || cy < br.top - 40) return;
      if (armedId === fid && preTarget) { dockFreeLayer(fid, preTarget); } else {
        cancelDock(); const { board, colW } = metrics();
        const w = Math.max(1, Math.min(COLS, Math.round(f.w / (colW + GAP)))), h = Math.max(1, Math.min(grid.maxHeight, Math.round(f.h / (colW + GAP))));
        const col = Math.max(0, Math.min(COLS - w, Math.round((r.left - br.left) / (colW + GAP)))), row = Math.max(0, Math.round((r.top - br.top) / (colW + GAP)));
        preSnap = grid.remember(getStickers()); armedId = fid; preTarget = { col, row, w, h }; el.classList.add('dock-armed');
        const list = getStickers().filter(s => entityKeyOf(s) !== f.originKey); list.push({ id: '__pre__', ...preTarget }); packLayout('__pre__', list); syncBoard();
        setRect($('snap-ghost'), rectOf(preTarget, colW)); $('snap-ghost').classList.add('show'); board.classList.add('grid-guides');
      }
    });
  });
  bindBoxResize(el, 'data-fdir', () => freeLayers.find(x => x.id === fid), 180, 120);
}
function discardFree(fid) {
  if (armedId === fid) cancelDock();
  const i = freeLayers.findIndex(x => x.id === fid); if (i < 0) return;
  const [f] = freeLayers.splice(i, 1); renderFree();
  if (f.kind === 'capsule') renderCaps();
  syncBoard();
}
