/**
 * Spatial Attention & Live-Sticker Interaction Engine (`spatial-attention.js`).
 *
 * Self-contained canvas enhancement connected synchronously to host
 * `window.parent.__NOVEN_SPATIAL_RUNTIME__`:
 * - Play and stop button on interactive stickers:
 *   gray ▶ (idle) <-> green/amber/red ■ (live, colored by THIS sticker's load).
 * - Continuous orbiting perimeter glow while a sticker hijacks attention
 *   (green -> amber -> red matching that sticker's load).
 * - The toolbar opens the shared live-player list, with a separate, guarded stop-all action.
 *
 * [设计意图]
 * - 需求与理想：交互式 HTML/WebGL 贴纸常态省电显示静态封面，点播放原地运行，暂停自动定格当前帧。
 * - 实际实现：同理想（标题栏用共用图标播放或停止。保留全出血封面、手动播放后抓帧与黑屏重抓。顶栏显示运行数，列表按编号保持焦点，全部停止需再次确认）。
 * - 取舍考量：WebGL 全开会拖死页面、全关又丧失可玩性，无封面也必须静态待机，只有显式点击播放才允许加载运行，并严格符号先于文字。
 * - 红线与升级条件：严禁当多余脚本删除；若迁移至宿主原生层，须 100% 保留播放/暂停、自动抓帧、黑屏重抓与负载面板。
 */
(() => {
  if (window.__NOVEN_SPATIAL_ATTN_INIT__) return;
  window.__NOVEN_SPATIAL_ATTN_INIT__ = true;

  const getRuntime = () => {
    try { return window.parent && window.parent !== window ? window.parent.__NOVEN_SPATIAL_RUNTIME__ : null; }
    catch { return null; }
  };

  const surfaces = '.sticker,.free-layer';

  const kindOfSticker = (el) => {
    const title = el.querySelector('.st-title')?.textContent || '';
    if (el.querySelector('video')) return 'video';
    if (el.querySelector('audio')) return 'media';
    if (/3d/i.test(title)) return '3d';
    return 'html';
  };

  /**
   * [设计意图] 试玩中的页面属于这张贴纸。换桌面或拖起时保留原有页面和游玩进度。
   * 保留的页面留在原容器里并隐藏，禁止复用它来变形出另一件作品。
   * 运行编号只在用户点击时分配，以免同名文件或其他对话的画布意外启动。
   * 项目关闭、来源丢失、主动停止时释放。只有原件与入口都相同才允许接回。
   */
  const playing = new Map();
  // Keep only a weak reference to the last live placement. Its body stays in the original player.
  const placementsByElement = new WeakMap();
  const original = s => s.portalTarget?.fileId || s.fileId || '';
  const keyOf = s => JSON.stringify([s.id, s.portalTarget?.id, original(s), s.url]);
  const parked = el => el.dataset.parked === '1';
  const stop = el => { if (el.dataset.runId) getRuntime()?.stopSticker(el.dataset.runId); };
  function release(el) {
    playing.delete(el.dataset.runId);
    delete el.dataset.runId;
    el.querySelector('.st-media :is(video,audio)')?.pause();
    if (parked(el)) el.remove();
  }
  function saveFrame(el, url) {
    if (url && el.isConnected && el.dataset.scope === currentScopeId && el.dataset.root === projectRootPath)
      window.saveMediaOverride?.('frame:' + el.dataset.id, url);
  }
  const bind = (el, s) => {
    if (el.dataset.runId && (el.dataset.sourceKey !== keyOf(s) || s.unavailable)) stop(el);
    if (s.frameUrl || s.url) placementsByElement.set(el, { ...s, ...originOf(s) });
    else placementsByElement.delete(el);
    el.dataset.sourceKey = keyOf(s);
    el.dataset.root = projectRootPath;
    el.dataset.scope = s.originScope || currentScopeId;
    el.dataset.sourceCap = s.originCap || getActiveCapId();
    el.dataset.sourceStickerId = s.portalTarget?.id || s.id;
    el.dataset.sourceFileId = original(s);
  };
  function park(el) {
    if (!playing.has(el.dataset.runId)) return false;
    el.dataset.parked = '1';
    el.style.display = 'none';
    el.inert = true;
    const rt = getRuntime(), attention = rt?.getSnapshot().attention;
    if (attention?.kind === 'sticker' && attention.id === el.dataset.runId) rt.blurAttention();
    return true;
  }
  function resume(s) {
    if (s.unavailable) return;
    for (const el of playing.values()) {
      if (!parked(el) || el.dataset.sourceKey !== keyOf(s) || el.dataset.root !== projectRootPath) continue;
      delete el.dataset.parked;
      el.inert = false;
      el.style.display = '';
      return el;
    }
  }
  function reconcile(payload, floating) {
    if (!playing.size && !floating) return;
    const active = new Map(Object.values(payload.entitiesByCap || {}).flat().map(s => [s.id, s]));
    // [设计意图] 换桌面时，运行中的游戏仍属于玩家亲手启动的那一份文件。
    // 以这次项目清单为准。同址的替身不能接手，废纸篓里的同名旧作也不能停止新游戏。
    const originals = new Map();
    for (const row of payload.catalog || []) if (row.fileId) originals.set(row.fileId, row);
    const placements = new Map();
    const shortcut = (id, target, fileId) => JSON.stringify([id, fileId || target]);
    for (const [key, board] of Object.entries(payload.persisted || {})) {
      if (!key.startsWith('noven.sp3:') || key.startsWith('noven.sp3:dir:.noven/trash/')) continue;
      for (const [cap, rows] of Object.entries(board?.layout || {})) {
        if (!Array.isArray(rows) || cap.startsWith('dir-.noven/trash/')) continue;
        for (const row of rows) {
          const scope = key.slice('noven.sp3:'.length);
          if (row?.isPortal && !row.portalTarget?.trashId)
            placements.set(shortcut(row.id, row.portalTarget?.id, row.portalTarget?.fileId), { scope, cap });
          else if (row?.entityKind === 'web.url' && !row.trashedWeb)
            placements.set(row.id, { scope, cap, url: row.url });
        }
      }
    }
    // An already loaded page is tied to its exact launch address. The floating
    // window itself may follow a rename, as long as the same file still exists.
    function resolve(id, sourceId, fileId, follow = false) {
      if (id !== sourceId && !placements.has(shortcut(id, sourceId, fileId))) return;
      if (sourceId?.startsWith('web-')) return placements.has(sourceId);
      const row = originals.get(fileId);
      if (!row || !!row.dir !== !!sourceId?.startsWith('dir-')) return;
      if (follow || sourceId === 'file-' + row.path) return row;
    }
    for (const el of playing.values()) {
      const { id, root, sourceStickerId: sourceId, sourceFileId, sourceKey } = el.dataset;
      const current = active.get(id);
      const originalSite = placements.get(sourceId);
      if (root !== payload.projectRoot || !resolve(id, sourceId, sourceFileId) ||
          (current && (current.unavailable || sourceKey !== keyOf(current))) ||
          (originalSite && originalSite.url !== placementsByElement.get(el)?.url)) {
        stop(el);
        continue;
      }
      // 单列的工作台可能已经收起，贴纸也可能换了位置。按最新归属判断能否回到桌面。
      const position = id === sourceId ? originalSite : placements.get(shortcut(id, sourceId, sourceFileId));
      if (position) {
        el.dataset.scope = position.scope;
        el.dataset.sourceCap = position.cap;
      }
    }
    return f => resolve(f.originStickerId, f.portalTarget?.id || f.originStickerId, original(f), true);
  }
  function focus(id, stickerId, floating) {
    const el = playing.get(id);
    if (!el || el.dataset.root !== projectRootPath || el.dataset.id !== stickerId) return;
    // [设计意图] 从原桌收起不等于停止。临时查看复用现成的悬浮层，不改摆放记录、不重新加载。
    if (floating && parked(el)) {
      const tile = placementsByElement.get(el);
      if (!tile || keyOf(tile) !== el.dataset.sourceKey) return;
      const w = Math.min(480, innerWidth - GAP * 2), h = Math.min(320, innerHeight - GAP * 2);
      spawnFree({ ...tile, kind: 'sticker', x: (innerWidth - w) / 2, y: (innerHeight - h) / 2, w, h });
    }
    if (parked(el)) return;
    el.focus({preventScroll:true});
    getRuntime()?.focusSticker(id);
  }
  window.__NOVEN_LIVE__ = { bind, park, resume, reconcile, focus };

  const titleOf = el => el.querySelector('.st-title')?.textContent?.trim() || el.dataset.id;
  function begin(el) {
    const rt = getRuntime();
    if (!rt || !el.dataset.id || !el.dataset.sourceKey || parked(el) || el.dataset.runId) return;
    const id = crypto.randomUUID();
    el.dataset.runId = id;
    playing.set(id, el);
    rt.startSticker({ id, scopeId: el.dataset.scope, title: titleOf(el), kind: kindOfSticker(el) }, () => release(el));
  }

  // [设计意图] 音视频只有一套原生播放控件。实际出声/出画后才计入列表，暂停和自然结束立即退出。
  // 损坏的媒体在原位重试，不凭一次点击猜测播放成功，也不让标题与画面在播放时跳动。
  const watched = new WeakSet();
  function observeMedia(media, el) {
    const title = titleOf(el);
    if (media.getAttribute('aria-label') !== title) media.setAttribute('aria-label', title);
    if (watched.has(media)) return;
    watched.add(media);
    const current = () => el.isConnected && el.contains(media);
    const failed = () => {
      if (!current()) return;
      stop(el);
      if (media.hidden || !current()) return;
      media.hidden = true;
      const retry = getRuntime().button(document, 'retryMedia', undefined, true);
      retry.addEventListener('click', e => {
        e.stopPropagation();
        // A decoder can keep the byte range that failed. Re-read the very same file identity.
        const address = new URL(media.src);
        address.searchParams.set('retry', crypto.randomUUID());
        media.src = address.href;
        media.load();
        media.play().catch(error => { if (error.name !== 'AbortError') failed(); });
      });
      media.parentElement.appendChild(retry);
    };
    media.addEventListener('playing', () => {
      if (!current() || (parked(el) && !el.dataset.runId)) { media.pause(); return; }
      if (media.paused || media.ended) return;
      if (media.hidden) {
        const retry = media.parentElement.querySelector('[data-action=retryMedia]');
        const focus = document.activeElement === retry;
        media.hidden = false;
        retry?.remove();
        if (focus) media.focus({ preventScroll: true });
      }
      begin(el);
    });
    const end = () => { if (current() && (media.paused || media.ended)) stop(el); };
    media.addEventListener('pause', end);
    media.addEventListener('ended', end);
    media.addEventListener('error', failed);
    media.addEventListener('pointerdown', () => {
      if (el.dataset.runId) getRuntime()?.focusSticker(el.dataset.runId);
    });
    if (media.error) failed();
    else if (!media.paused && !media.ended && media.readyState >= 3) begin(el);
  }

  const enhancedBodies = new WeakSet();
  function enhanceStickers() {
    document.querySelectorAll(surfaces).forEach((el) => {
      const media = el.querySelector('.st-media :is(video,audio)');
      if (media || el.classList.contains('is-card') || !el.querySelector('.html-thumb,.html-thumb-frame')) {
        el.querySelector('.st-live-btn')?.remove();
        if (media) observeMedia(media, el);
        return;
      }
      const head = el.querySelector('.st-head');
      if (!head || head.querySelector('.st-live-btn')) return;
      const btn = getRuntime().button(document,'playPage');
      btn.classList.add('st-live-btn');
      btn.dataset.load = 'normal';
      const more = head.querySelector('.st-more');
      if (more) head.insertBefore(btn, more);
      else head.appendChild(btn);

      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (el.dataset.runId) stop(el);
        else begin(el);
      });

      // Clicking inside an already-running sticker's body re-hijacks attention instead of opening fullscreen modal.
      const body = el.querySelector('.st-body');
      if (body && !enhancedBodies.has(body)) {
        enhancedBodies.add(body);
        body.addEventListener('pointerdown', (e) => {
          if (!el.classList.contains('is-live')) return;
          const rt = getRuntime();
          const sid = el.dataset.runId;
          if (rt && sid) rt.focusSticker(sid);
          e.stopPropagation();
        }, true);
        body.addEventListener('click', (e) => {
          if (el.classList.contains('is-live')) e.stopPropagation();
        }, true);
      }
    });
  }

  function capturePage(frame, cover = false) {
    if (!frame?.contentWindow || !frame.hasAttribute('src')) return Promise.resolve('');
    return new Promise(resolve => {
      const { port1, port2 } = new MessageChannel();
      const finish = data => { clearTimeout(timer); port1.close(); resolve(data); };
      const timer = setTimeout(() => finish(''), 1800);
      port1.onmessage = event => {
        const data = event.data?.data;
        finish(frame.isConnected && frame.hasAttribute('src') && event.data?.noven === 'screenshot'
          && typeof data === 'string' && data.length <= 6 * 1024 * 1024
          && /^data:image\/(?:png|jpeg);base64,[a-z0-9+/=]+$/i.test(data) ? data : '');
      };
      try { frame.contentWindow.postMessage({ noven: 'capture', cover }, '*', [port2]); }
      catch { finish(''); }
    });
  }

  function syncUI() {
    enhanceStickers();
    const rt = getRuntime();
    if (!rt) return;
    const snap = rt.getSnapshot();
    const byId = new Map(snap.running.map(x => [x.id, x]));

    document.querySelectorAll(surfaces).forEach((el) => {
      const sid = el.dataset.runId;
      const entry = sid ? byId.get(sid) : undefined;
      const isLive = Boolean(entry);
      const hasAttn = isLive && snap.attention.kind === 'sticker' && snap.attention.id === sid;
      el.classList.toggle('is-live', isLive);
      el.classList.toggle('has-attention', hasAttn);
      if (entry) el.dataset.load = entry.loadLevel;
      else delete el.dataset.load;

      const btn = el.querySelector('.st-live-btn');
      if (btn) {
        btn.classList.toggle('is-live', isLive);
        btn.dataset.load = entry ? entry.loadLevel : 'normal';
        const label = isLive ? currentUiCopy?.stopPage : currentUiCopy?.runPage;
        const title = titleOf(el);
        if (label) rt.setAction(btn, isLive ? 'stopPage' : 'playPage', label + ' ' + title);
      }
      // Mount iframe srcdoc/src ONLY when sticker is live; unload immediately on pause (zero idle burn!).
      el.querySelectorAll('.html-thumb-frame').forEach((frame) => {
        if (isLive) {
          if (frame.dataset.srcdoc && !frame.getAttribute('srcdoc')) {
            frame.setAttribute('srcdoc', frame.dataset.srcdoc);
          } else if (frame.dataset.src && !frame.getAttribute('src')) {
            frame.setAttribute('src', frame.dataset.src);
            if (!frame.dataset.frameHooked) {
              frame.dataset.frameHooked = '1';
              frame.addEventListener('load', () => {
                setTimeout(() => {
                  if (!el.classList.contains('is-live')) return;
                  capturePage(frame, true).then(dataUrl => {
                    if (el.dataset.runId === sid && el.contains(frame)) saveFrame(el, dataUrl);
                  });
                }, 1400);
              }, { once: true });
            }
          }
        } else {
          if (frame.getAttribute('src')) {
            frame.removeAttribute('src');
            delete frame.dataset.frameHooked;
            if (el.isConnected && !parked(el)) requestAnimationFrame(() => window.syncBoard?.());
          }
          if (frame.getAttribute('srcdoc')) {
            frame.removeAttribute('srcdoc');
          }
        }
      });
    });

    if (activePlayers !== snap.running.length) {
      activePlayers = snap.running.length;
      reportTools();
    }
  }

  // Click empty canvas or press Esc to release sticker attention.
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.sticker.is-live,.free-layer.is-live')) {
      const rt = getRuntime();
      if (rt && rt.getSnapshot().attention.kind === 'sticker') rt.blurAttention();
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const rt = getRuntime();
      if (rt && rt.getSnapshot().attention.kind === 'sticker') rt.blurAttention();
    }
  });

  // One observer for both surfaces. Reusing the frame also reuses its playing entry.
  const boot = () => {
    syncUI();
    let raf = 0;
    const watch = new MutationObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; syncUI(); });
    });
    for (const id of ['grid-board', 'free-root']) {
      const root = document.getElementById(id);
      if (root) watch.observe(root, { childList: true, subtree: true });
    }
    const rt = getRuntime();
    const unsubscribe = rt?.subscribe(syncUI);
    window.addEventListener('pagehide', () => {
      watch.disconnect();
      cancelAnimationFrame(raf);
      unsubscribe?.();
      for (const el of playing.values()) stop(el);
    }, { once: true });
  };
  // Native live capture bridge: responds to `NOVEN_SPATIAL_CAPTURE_LIVE` from host MCP
  // so agents can inspect the user's open canvas/stickers directly without launching Chrome.
  let captureFlashTimer = 0;
  const flashCaptureViewfinder = (rawRect, label) => {
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!vw || !vh) return;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const left = clamp(Math.round(rawRect.left), 2, Math.max(2, vw - 24));
    const top = clamp(Math.round(rawRect.top), 2, Math.max(2, vh - 24));
    const width = clamp(Math.round(rawRect.width), 24, Math.max(24, vw - left - 2));
    const height = clamp(Math.round(rawRect.height), 24, Math.max(24, vh - top - 2));
    if (captureFlashTimer) {
      clearTimeout(captureFlashTimer);
      captureFlashTimer = 0;
    }
    document.querySelector('[data-noven-capture-frame]')?.remove();
    const frame = document.createElement('div');
    frame.className = 'nv-capture-viewfinder';
    frame.setAttribute('data-nd-overlay', '');
    frame.setAttribute('data-noven-capture-frame', '');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.left = left + 'px';
    frame.style.top = top + 'px';
    frame.style.width = width + 'px';
    frame.style.height = height + 'px';
    for (let i = 0; i < 4; i++) frame.appendChild(document.createElement('i'));
    if (label) {
      const tag = document.createElement('span');
      tag.className = 'nv-capture-viewfinder-label';
      tag.textContent = String(label).slice(0, 64);
      frame.appendChild(tag);
    }
    // Never steal focus or interrupt pointer/text selection.
    document.body.appendChild(frame);
    captureFlashTimer = setTimeout(() => {
      captureFlashTimer = 0;
      frame.remove();
    }, 900);
  };

  window.addEventListener('message', (ev) => {
    if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
    if (!ev.data || ev.data.type !== 'NOVEN_SPATIAL_CAPTURE_LIVE' || !ev.data.requestId) return;
    const requestId = ev.data.requestId;
    const wantId = ev.data.stickerId || '';
    const wantPath = ev.data.path || '';
    const wantRegion = ev.data.region && typeof ev.data.region === 'object' ? ev.data.region : null;

    const captureImageFromEl = async el => {
      const frame = el.querySelector('iframe.html-thumb-frame');
      if (frame) return el.classList.contains('is-live') ? await capturePage(frame) || null : null;
      try {
        // Local artwork explains a sticker. Only the original media can answer a capture request.
        const node = el.querySelector('.st-body :is(video, img)');
        const w = node?.videoWidth || node?.naturalWidth, h = node?.videoHeight || node?.naturalHeight;
        if (!w || !h) return null;
        const scale = Math.min(1, 960 / Math.max(w, h));
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(w * scale));
        out.height = Math.max(1, Math.round(h * scale));
        out.getContext('2d').drawImage(node, 0, 0, out.width, out.height);
        return out.toDataURL('image/png');
      } catch { return null; }
    };

    const runCapture = async () => {
      const scopeId = currentScopeId, activeCapId = getActiveCapId();
      const stickers = Array.from(document.querySelectorAll(surfaces)).filter(el => !parked(el) && !el.classList.contains('morph-out')).map((el) => {
        const r = el.getBoundingClientRect();
        return {
          id: el.dataset.id || '',
          title: el.querySelector('.st-title')?.textContent?.trim() || '',
          path: el.dataset.path || '',
          isLive: el.classList.contains('is-live'),
          width: Math.round(r.width),
          height: Math.round(r.height),
          el,
        };
      });

      const matches = stickers.filter(sticker => (!wantId || sticker.id === wantId) && (!wantPath || sticker.path === wantPath));
      const target = wantId || wantPath ? (matches.length === 1 ? matches[0] : null)
        : stickers.find(s => s.isLive);
      const runId = target?.el.dataset.runId;
      const dataUrl = target ? await captureImageFromEl(target.el) : null;
      if (scopeId !== currentScopeId || activeCapId !== getActiveCapId() ||
          (target && (target.el.dataset.runId !== runId || !target.el.isConnected || parked(target.el)))) {
        window.parent.postMessage({ type: 'NOVEN_SPATIAL_CAPTURE_RESULT', requestId,
          payload: { ok: false, error: 'The requested view changed' } }, window.location.origin);
        return;
      }

      const mhTitle = document.getElementById('mh-title')?.textContent?.trim() || '';
      const mhLogo = document.getElementById('mh-logo');
      const activeCap = document.querySelector('.capsule.active')?.textContent?.trim() || '';

      // Flash an in-place, non-interactive mint viewfinder on the captured target/region.
      if (wantRegion && Number.isFinite(wantRegion.x) && Number.isFinite(wantRegion.y) &&
          Number.isFinite(wantRegion.width) && Number.isFinite(wantRegion.height) &&
          wantRegion.width > 0 && wantRegion.height > 0) {
        flashCaptureViewfinder(
          { left: wantRegion.x, top: wantRegion.y, width: wantRegion.width, height: wantRegion.height },
          `${Math.round(wantRegion.width)} × ${Math.round(wantRegion.height)}`
        );
      } else if (target?.el) {
        const box = target.el.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
          flashCaptureViewfinder(box, target.title || target.path.split('/').pop() || activeCap || '画布取景');
        }
      } else {
        const stage = document.getElementById('stage-wrap') || document.documentElement;
        const box = stage.getBoundingClientRect();
        flashCaptureViewfinder(
          { left: box.left + 8, top: box.top + 8, width: Math.max(24, box.width - 16), height: Math.max(24, box.height - 16) },
          activeCap || '当前画布'
        );
      }

      window.parent.postMessage({
        type: 'NOVEN_SPATIAL_CAPTURE_RESULT',
        requestId,
        payload: {
          dataUrl,
          activeCap, activeCapId, scopeId,
          masthead: {
            title: mhTitle,
            avatarVisible: Boolean(mhLogo && mhLogo.style.display !== 'none' && mhLogo.getAttribute('src')),
          },
          stickers: stickers.map(({ el: _el, ...rest }) => rest),
          ...(wantId || wantPath ? { ok: !!target, ...(!target && { error: 'Requested sticker is not on the visible desk' }) } : {}),
        },
      }, window.location.origin);
    };

    requestAnimationFrame(() => requestAnimationFrame(runCapture));
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
