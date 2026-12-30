/** Shared by project, room and linked sticker shells in spatial-canvas. */
function stickerLabel(s, fallback) {
  if (s.readingLabel && !s.displayTitle && !s.unavailable) return s.readingLabel;
  if (!s.path || s.card || s.displayTitle || s.unavailable || !currentUiCopy) return fallback;
  if (s.title === 'package.json') return currentUiCopy.projectScripts;
  if (/^readme\.(?:md|markdown|txt)$/i.test(s.title)) return currentUiCopy.projectGuide;
  return fallback;
}

function stickerCoverOf(s) { return projectArt(s.coverUrl); }

// Only the studio owns this markup. An assistant supplies an illustration name
// and a short line of text, never an element, a file address or a stylesheet.
function illustrationScene(art) {
  const photo = file => '<img alt="" draggable="false" loading="lazy" src="api/noven-assets?name=' + file + '">';
  const screen = '<div class="face-window"><b></b><i></i><i></i><i></i></div>';
  const sheet = '<span class="face-sheet"><i></i><i></i><i></i></span>';
  switch (art) {
    case 'studio': return photo('first-afternoon.png');
    case 'desktop': return '<div class="face-monitor">' + photo('tide.png') + screen + '</div>';
    case 'browser': return '<div class="face-browser">' + photo('first-afternoon.png') +
      '<span></span></div><div class="face-globe">' + icon('globe') + '</div>';
    case 'layout': return screen + '<div class="face-tool">' + icon('brush') + '</div>';
    case 'gallery': return photo('lake-at-dawn.jpg') + photo('first-afternoon.png') + photo('cat-on-goose.webp');
    case 'chat': return '<div class="face-message">' + icon('assistant') + '</div><div class="face-reply"><b></b></div>';
    case 'certificate': return sheet + '<div class="face-seal">' + icon('check') + '</div>';
    default: {
      const symbol = { folder: 'folder', reading: 'book', sound: 'audio', movie: 'video', code: 'code',
        map: 'compass', calendar: 'calendar', game: 'game', portrait: 'person' };
      return sheet + '<div class="face-tool">' + icon(Object.hasOwn(symbol, art) ? symbol[art] : 'note') + '</div>';
    }
  }
}

function showIllustration(el, tile) {
  const face = !tile.unavailable && tile.illustration;
  let figure = el.querySelector(':scope > .nv-illustration');
  if (!face) {
    if (figure) {
      figure.remove();
      delete el.dataset.face;
      el.removeAttribute('aria-description');
      el.removeAttribute('title');
    }
    return false;
  }
  if (!figure) {
    figure = document.createElement('figure');
    figure.className = 'nv-illustration';
    figure.setAttribute('aria-hidden', 'true');
    figure.innerHTML = '<div class="face-picture"></div><figcaption></figcaption>';
    el.querySelector('.st-body').before(figure);
  }
  if (el.dataset.face !== face.art) {
    el.dataset.face = face.art;
    figure.firstElementChild.innerHTML = illustrationScene(face.art);
  }
  if (figure.lastElementChild.textContent !== face.caption) {
    figure.lastElementChild.textContent = face.caption;
    el.setAttribute('aria-description', face.caption);
    el.title = face.caption;
  }
  return true;
}

/** [设计意图] 贴纸标题识别对象，封面只区分网页与本地程序。网址参数不作封面文字。
 * 保留惰性加载，预览贴纸不会因此访问外站。 */
function programCover(symbol, detail) {
  const caption = detail ? `<span class="html-cover-sub">${esc(detail)}</span>` : '';
  return `<div class="html-cover-art"><span class="html-cover-glyph">${icon(symbol)}</span>${caption}</div>`;
}

function renderStickerBody(s) {
  if (s.unavailable) return window.__NOVEN_MISSING_LINK__(Boolean(s.trashId), s.unverified);
  const cov = s.illustration ? '' : stickerCoverOf(s);
  if (s.entityKind === 'web.url' && s.url) {
    if (!/^https?:\/\//iu.test(s.url) || !URL.canParse(s.url)) return '';
    const url = new URL(s.url);
    const detail = s.title === url.host ? '' : url.host;
    const cover = cov
      ? `<img class="html-cover-img" src="${esc(cov)}" alt="" loading="lazy"><div class="ref-scrim"></div>`
      : programCover('globe', detail);
    return `<div class="html-thumb${cov ? ' has-img' : ''}">${cover}
      <iframe class="html-thumb-frame" title="${esc(s.title)}" sandbox="allow-scripts allow-forms allow-popups" loading="lazy" tabindex="-1" data-src="${esc(s.url)}"></iframe></div>`;
  }
  if (s.folderPath || Array.isArray(s.folderEntries)) return window.__NOVEN_RENDER_FOLDER__?.({ ...s, avatarUrl: projectArt(s.avatarUrl) }, cov) || '';
  if (cov && s.fileKind !== 'image' && !(s.fileKind === 'html' && s.frameUrl)) return `<div class="ref-card has-img"><img src="${esc(cov)}" alt="" loading="lazy"><div class="ref-scrim"></div></div>`;
  if (s.entityKind === 'workbench.stage') return '<div class="html-thumb-empty">' + esc(s.title) + '</div>';
  if (s.entityKind === 'workspace.doc') {
    if (s.fileKind === 'image' && (cov || s.frameUrl)) {
      const src = cov || s.frameUrl;
      return `<div class="ref-card has-img${cov ? '' : ' original-image'}"><img src="${esc(src)}" alt="" loading="lazy"></div>`;
    }
    if (s.fileKind === 'video' && s.frameUrl) {
      return `<div class="st-media"><video src="${esc(s.frameUrl)}" controls playsinline preload="metadata"></video></div>`;
    }
    if (s.fileKind === 'audio' && s.frameUrl) {
      return `<div class="st-media"><audio src="${esc(s.frameUrl)}" controls preload="metadata"></audio></div>`;
    }
    if (s.fileKind === 'html' && s.frameUrl) {
      const frameCov = cov || projectArt(loadMediaOverrides(s.originScope || currentScopeId)['frame:' + s.id]);
      const staticUrl = s.frameUrl.includes('noven-live=1') ? s.frameUrl.replace('noven-live=1', 'noven-static=1') : `${s.frameUrl}${s.frameUrl.includes('?') ? '&' : '?'}noven-static=1`;
      const cover = frameCov
        ? `<img class="html-cover-img" src="${esc(frameCov)}" alt="" loading="lazy" style="object-position:center"><div class="ref-scrim"></div>`
        : s.card ? `<iframe class="html-static-frame" sandbox="" loading="lazy" tabindex="-1" src="${esc(staticUrl)}"></iframe>`
        : programCover(fileIconName(s.path || s.portalTarget?.id || s.title), s.subtitle && s.subtitle !== s.title && s.subtitle !== s.path ? s.subtitle : '');
      const frame = s.card ? '' : `<iframe class="html-thumb-frame" sandbox="allow-scripts allow-forms allow-popups allow-modals" loading="lazy" tabindex="-1" data-src="${esc(s.frameUrl)}"></iframe>`;
      return `<div class="html-thumb${frameCov ? ' has-img' : ''}">${cover}${frame}</div>`;
    }
    if (s.fileKind === 'pdf' && s.frameUrl) {
      return `<div style="position:relative;width:100%;height:100%;overflow:hidden"><iframe src="${esc(s.frameUrl)}" style="width:100%;height:100%;border:0;display:block"></iframe></div>`;
    }
    const path = s.path || s.portalTarget?.id?.replace(/^file-/, '') || '';
    const label = stickerLabel(s, window.__NOVEN_DISPLAY_TITLE__?.(s)?.label || s.title);
    let body = s.excerpt || (s.subtitle !== path && s.subtitle !== s.title ? s.subtitle : '');
    if (body && s.fileKind === 'markdown') {
      const [first, ...lines] = body.split('\n');
      const repeat = first === label || first === s.title;
      const title = !repeat && lines.length && first.length <= 30 ? `<b>${esc(first)}</b>` : '';
      const text = title || repeat ? lines : [first, ...lines];
      if (text.length) return `<div class="rt-card"><div class="rt-prose rt-note">${title}${text.map(line => `<span>${esc(line)}</span>`).join('')}</div></div>`;
      body = '';
    }
    return body && body !== label && body !== path
      ? `<div class="rt-card"><div class="rt-prose">${esc(body)}</div></div>`
      : `<div class="doc-symbol">${icon(fileIconName(path || s.title))}</div>`;
  }
  return s.excerpt
    ? `<div class="rt-card"><div class="rt-prose">${esc(s.excerpt)}</div></div>`
    : '<div class="blank-slot"></div>';
}

// The proposal shares the same static art, title and crop, never the live player.
function previewStickerContent(tile, title, cover) {
  const paper = document.createElement('div');
  paper.className = 'nv-work-sheet';
  paper.inert = true;
  paper.setAttribute('aria-hidden','true');
  paper.innerHTML = '<div class="st-head"><span class="st-tw"><span class="st-title"></span></span></div><div class="st-body"></div>';
  paper.querySelector('.st-title').textContent = title;
  if (cover) {
    // Use the original static cover and its heading, never start a second player.
    const heading = tileEls.get(tile.id)?.querySelector(':scope > .st-head')?.cloneNode(true);
    if (heading) {
      heading.querySelectorAll('button,input,[contenteditable]').forEach(node=>node.remove());
      paper.firstElementChild.replaceWith(heading);
    }
    paper.classList.add('nv-photo-sheet');
    const folder = tile.folderPath || Array.isArray(tile.folderEntries);
    paper.classList.toggle('has-full-cover', !folder);
    const image = { ...tile, illustration:undefined, coverUrl:cover, url:undefined, frameUrl:undefined };
    paper.querySelector('.st-body').innerHTML = renderStickerBody(image);
    return paper;
  }
  if (tileEls.get(tile.id)?.querySelector(':scope > .nv-launch')) {
    const inset = document.createElement('div');
    inset.className = 'nv-launch';
    paper.append(inset);
  }
  showIllustration(paper, tile);
  return paper;
}

function applyStickerContent(el, s) {
  el.setAttribute('aria-label',s.title);
  window.__NOVEN_LIVE__?.bind(el, s);
  el.dataset.id = s.id;
  el.dataset.ekey = entityKeyOf(s); el.dataset.path = s.path || '';
  el.dataset.sourcePath = fileOf(s) || '';
  el.dataset.sourceId = s.portalTarget?.fileId || s.fileId || '';
  el.dataset.role = el.dataset.sourcePath ? grid.entryRole(el.dataset.sourcePath) : '';
  const illustrated = showIllustration(el, s);
  const effCov = illustrated ? '' : stickerCoverOf(s);
  el.dataset.folderPath = s.folderPath || "";
  el.dataset.folderId = s.folderPath ? s.fileId : "";
  el.classList.toggle("is-folder", !!s.folderPath);
  el.classList.toggle("is-theme-card", !illustrated && !!s.isTheme);
  el.classList.toggle("is-media-card", !illustrated && (s.entityKind === 'workspace.doc' && (s.fileKind === 'image' || s.fileKind === 'video' || s.fileKind === 'html')));
  el.classList.toggle("is-web-card", s.entityKind === 'web.url');
  const count = el.querySelector(".folder-count");
  count.hidden = !s.folderPath || !!s.isTheme;
  count.textContent = s.folderCountLabel || "";
  el.classList.toggle('compact', s.w <= 3 || s.h <= 2);
  el.classList.toggle('is-card', !!s.card);
  el.classList.toggle('is-strip', s.h === 1 && s.w >= 6);
  el.classList.toggle('is-locked', Boolean(s.locked));
  const folder = !s.isTheme && (s.folderPath || Array.isArray(s.folderEntries));
  const shortFile = !illustrated && s.h === 1 && s.w >= 2 && el.dataset.role !== 'action' && ['code','binary','html'].includes(s.fileKind);
  el.classList.toggle('is-file-label', shortFile);
  const symbol = folder ? 'folder' : shortFile ? fileIconName(el.dataset.sourcePath) : '';
  const glyph = el.querySelector('.st-head > .fc-glyph');
  if (glyph?.dataset.symbol !== symbol) {
    glyph?.remove();
    if (symbol) el.querySelector('.st-tw').insertAdjacentHTML('beforebegin', `<span class="fc-glyph" data-symbol="${symbol}" aria-hidden="true">${icon(symbol)}</span>`);
  }
  const dt = window.__NOVEN_DISPLAY_TITLE__ ? window.__NOVEN_DISPLAY_TITLE__(s) : { label: s.title, ext: '' };
  const t = el.querySelector('.st-title'); if (t) { t.dataset.tid = s.id; t.textContent = stickerLabel(s, dt.label); t.title = (s.path || s.folderPath || s.portalTarget?.id?.replace(/^(?:file-|dir-)/,''))?.split('/').at(-1) || s.title || ''; }
  const ps = el.querySelector('.portal-slot'); if (ps) ps.innerHTML = (s.isPortal ? IC.portal : '') + (dt.ext ? `<span class="st-ext">${esc(dt.ext)}</span>` : '');
  const frameCov = (s.entityKind === 'workspace.doc' && s.fileKind === 'html') ? (loadMediaOverrides(s.originScope || currentScopeId)['frame:' + s.id] || '') : '';
  el.classList.toggle('has-full-cover', !illustrated && Boolean(effCov || frameCov) && !folder);
  el.classList.toggle('is-selected', selectedSticker === s.id);
  const player = s.url || ['html', 'audio', 'video'].includes(s.fileKind);
  const omitBody = illustrated && !player;
  const bodyKey = `${omitBody}|${s.entityKind || ''}|${s.unverified ? 'changed' : s.unavailable || ''}|${s.trashId || ''}|${effCov}|${s.avatarUrl || ''}|${frameCov.length}|${s.fileKind || ''}|${s.frameUrl || ''}|${s.url || ''}|${s.excerpt || ''}|${s.subtitle || ''}|${s.title}|${s.id}|${JSON.stringify([s.isTheme, s.folderCountLabel, s.folderEmptyHint, s.folderEntries?.length === 1 ? s.folderEntries[0].path : ''])}`;
  if (el.dataset.bkey !== bodyKey && !el.dataset.runId) {
    el.dataset.bkey = bodyKey;
    const bd = el.querySelector('.st-body');
    // Keep the original player and its controls. Changing artwork never starts media.
    if (bd) bd.innerHTML = omitBody ? '' : renderStickerBody(s);
  }
  el.querySelector('.st-pill').textContent = `${s.w} × ${s.h}`;
}
