/* Noven Design · 浏览器几何与交互体检器
 * 能力覆盖：
 *  1. 只读几何体检：可见控件热区尺寸、五点命中、可读名称、图标光学居中、工具条 <=3 图标上限、悬浮孤岛检验
 *  2. 交互开合体检（可选 probeToggles: true 或独立方法）：
 *     - checkAnchorShift：开合锚点位移检验（触发前后 getBoundingClientRect 位移 > 1px 报红）
 *     - checkToggleReversible：二次点击可逆性检验（连点两次未回到初始状态报红）
 *     - checkFloatingIslands：悬浮孤岛、无标签图标与超 3 图标同组检验
 * 不采集正文或输入内容、不发任何网络请求。 */
(function (root) {
  'use strict';

  const round = n => Math.round(n * 10) / 10;
  const DEFAULT_ROW = '[data-nd-tools],[role="toolbar"],[data-nd-group]';
  const TOGGLE_SELECTOR = '[data-nd-toggle],[aria-expanded]';
  const OWNED_FLOAT_SELECTOR = [
    '[data-nd-slot]',
    '[data-nd-overlay]',
    '[data-nd-allow-float]',
    '[data-nd-object-action]',
    'header',
    'nav',
    'footer',
    'dialog',
    '[role="banner"]',
    '[role="navigation"]',
    '[role="menu"]',
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[role="tooltip"]',
    '.nd-menu',
    '.nd-tip'
  ].join(',');

  function getDocView(target) {
    const doc = target?.ownerDocument || (target?.nodeType === 9 ? target : document);
    const view = doc.defaultView || window;
    return { doc, view };
  }

  function hasAccessibleName(el, doc) {
    const refs = el.getAttribute?.('aria-labelledby')?.split(/\s+/) || [];
    return Boolean(
      el.getAttribute?.('aria-label')?.trim() ||
      refs.some(id => doc.getElementById?.(id)?.textContent?.trim()) ||
      el.getAttribute?.('title')?.trim() ||
      el.innerText?.trim() ||
      [...(el.querySelectorAll?.('img[alt]') || [])].some(img => img.alt?.trim())
    );
  }

  function isIgnoredDescendant(el, rootTarget) {
    const ignored = el.closest?.('[data-nd-inspect-ignore]');
    if (!ignored) return false;
    if (rootTarget && rootTarget.nodeType === 1) {
      if (rootTarget === ignored || ignored.contains?.(rootTarget)) return false;
    }
    return true;
  }

  function findControlledPanel(button, doc) {
    const id = button.getAttribute?.('aria-controls');
    if (id && doc?.getElementById) return doc.getElementById(id);
    return null;
  }

  function readPanelHidden(panel) {
    if (!panel) return null;
    if (typeof panel.hidden === 'boolean') return panel.hidden;
    return panel.getAttribute?.('aria-hidden') === 'true';
  }

  function waitFrames(view) {
    return new Promise(resolve => {
      const next = () => {
        if (typeof view?.requestAnimationFrame === 'function') {
          view.requestAnimationFrame(() => view.requestAnimationFrame(() => setTimeout(resolve, 0)));
        } else {
          setTimeout(resolve, 0);
        }
      };
      Promise.resolve().then(next);
    });
  }

  function isElementBlocked(el) {
    return Boolean(el.matches?.(':disabled,[aria-disabled="true"]') || el.closest?.('[inert]'));
  }

  async function checkAnchorShiftAsync(anchor, { tolerance = 1, axis = 'both', restore = true } = {}) {
    if (!anchor || typeof anchor.getBoundingClientRect !== 'function') {
      throw new TypeError('checkAnchorShiftAsync 需要有效的 DOM 元素');
    }
    const { doc, view } = getDocView(anchor);
    const read = () => {
      const r = anchor.getBoundingClientRect();
      return { left: round(r.left), top: round(r.top), width: round(r.width), height: round(r.height) };
    };
    const before = read();
    anchor.click?.();
    await waitFrames(view);
    const afterOpen = read();
    const dx = round(afterOpen.left - before.left);
    const dy = round(afterOpen.top - before.top);

    let afterClose = afterOpen;
    let closeDx = 0;
    let closeDy = 0;
    if (restore) {
      if (isElementBlocked(anchor)) {
        doc.dispatchEvent(new (view.KeyboardEvent || KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
      } else {
        anchor.click?.();
      }
      await waitFrames(view);
      afterClose = read();
      closeDx = round(afterClose.left - before.left);
      closeDy = round(afterClose.top - before.top);
    }

    const deltaFor = (x, y) => (axis === 'x' ? Math.abs(x) : axis === 'y' ? Math.abs(y) : Math.max(Math.abs(x), Math.abs(y)));
    const maxDelta = round(Math.max(deltaFor(dx, dy), restore ? deltaFor(closeDx, closeDy) : 0));
    const ok = maxDelta <= tolerance;
    return { ok, dx, dy, closeDx, closeDy, maxDelta, tolerance, axis, before, afterOpen, afterClose };
  }

  async function checkToggleReversibleAsync(button, { panel = null } = {}) {
    if (!button || typeof button.click !== 'function') {
      throw new TypeError('checkToggleReversibleAsync 需要可点击的 DOM 元素');
    }
    const { doc, view } = getDocView(button);
    const targetPanel = panel || findControlledPanel(button, doc);
    const initialExpanded = button.getAttribute?.('aria-expanded') ?? null;
    const initialPanelHidden = readPanelHidden(targetPanel);

    button.click();
    await waitFrames(view);
    const afterFirst = button.getAttribute?.('aria-expanded') ?? null;
    const panelAfterFirst = readPanelHidden(targetPanel);

    const escaped = isElementBlocked(button);
    if (escaped) {
      doc.dispatchEvent(new (view.KeyboardEvent || KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
    } else {
      button.click();
    }
    await waitFrames(view);
    const afterSecond = button.getAttribute?.('aria-expanded') ?? null;
    const panelAfterSecond = readPanelHidden(targetPanel);

    const toggled = (afterFirst !== initialExpanded) ||
      (targetPanel !== null && panelAfterFirst !== initialPanelHidden);
    const expandedRestored = afterSecond === initialExpanded;
    const panelRestored = targetPanel === null || panelAfterSecond === initialPanelHidden;
    const ok = Boolean(toggled && expandedRestored && panelRestored);

    return {
      ok,
      toggled,
      escaped,
      initialExpanded,
      afterFirst,
      afterSecond,
      panelRestored
    };
  }

  // [自动红灯 1] 开合锚点位移检验：对比触发前后锚点 getBoundingClientRect()，位移 > tolerance (默认 1px) 报红
  function checkAnchorShift(anchor, { tolerance = 1, axis = 'both', restore = true } = {}) {
    if (!anchor || typeof anchor.getBoundingClientRect !== 'function') {
      throw new TypeError('checkAnchorShift 需要有效的 DOM 元素');
    }
    const read = () => {
      const r = anchor.getBoundingClientRect();
      return { left: round(r.left), top: round(r.top), width: round(r.width), height: round(r.height) };
    };
    const before = read();
    anchor.click?.();
    const afterOpen = read();
    const dx = round(afterOpen.left - before.left);
    const dy = round(afterOpen.top - before.top);

    let afterClose = afterOpen;
    let closeDx = 0;
    let closeDy = 0;
    if (restore) {
      anchor.click?.();
      afterClose = read();
      closeDx = round(afterClose.left - before.left);
      closeDy = round(afterClose.top - before.top);
    }

    const deltaFor = (x, y) => (axis === 'x' ? Math.abs(x) : axis === 'y' ? Math.abs(y) : Math.max(Math.abs(x), Math.abs(y)));
    const maxDelta = round(Math.max(deltaFor(dx, dy), restore ? deltaFor(closeDx, closeDy) : 0));
    const ok = maxDelta <= tolerance;
    return { ok, dx, dy, closeDx, closeDy, maxDelta, tolerance, axis, before, afterOpen, afterClose };
  }

  // [自动红灯 2] 二次点击可逆性检验：连续点击同一 [data-nd-toggle] / aria-expanded 按钮两次，未回到初始状态报红
  function checkToggleReversible(button, { panel = null } = {}) {
    if (!button || typeof button.click !== 'function') {
      throw new TypeError('checkToggleReversible 需要可点击的 DOM 元素');
    }
    const doc = button.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const targetPanel = panel || findControlledPanel(button, doc);
    const initialExpanded = button.getAttribute?.('aria-expanded') ?? null;
    const initialPanelHidden = readPanelHidden(targetPanel);

    button.click();
    const afterFirst = button.getAttribute?.('aria-expanded') ?? null;
    const panelAfterFirst = readPanelHidden(targetPanel);

    button.click();
    const afterSecond = button.getAttribute?.('aria-expanded') ?? null;
    const panelAfterSecond = readPanelHidden(targetPanel);

    const toggled = (afterFirst !== initialExpanded) ||
      (targetPanel !== null && panelAfterFirst !== initialPanelHidden);
    const expandedRestored = afterSecond === initialExpanded;
    const panelRestored = targetPanel === null || panelAfterSecond === initialPanelHidden;
    const ok = Boolean(toggled && expandedRestored && panelRestored);

    return {
      ok,
      toggled,
      initialExpanded,
      afterFirst,
      afterSecond,
      panelRestored
    };
  }

  // 检测单个控件是否属于未声明容器归属的悬浮孤岛
  function detectFloatingIsland(el, doc, view) {
    const surface = el.closest?.('[data-nd-slot="surface"]');
    let cur = el;
    let hasOwnedWrapper = false;
    while (cur && cur !== doc.body && cur !== doc.documentElement) {
      if (cur.matches?.(OWNED_FLOAT_SELECTOR)) {
        // 如果命中的是 surface 自身，不算为悬浮孤岛的豁免容器
        if (!surface || cur !== surface) hasOwnedWrapper = true;
      }
      const st = view.getComputedStyle?.(cur);
      if (st) {
        if (st.position === 'fixed' && !hasOwnedWrapper) {
          return { floating: true, reason: 'unowned-fixed' };
        }
        if (surface && cur !== surface && surface.contains?.(cur) &&
            (st.position === 'fixed' || st.position === 'absolute') && !hasOwnedWrapper) {
          return { floating: true, reason: 'surface-floating-island' };
        }
      }
      cur = cur.parentElement;
    }
    return { floating: false, reason: null };
  }

  // [自动红灯 3] 悬浮孤岛、无标签图标与同组常驻图标超 3 个检验
  function checkFloatingIslands(target = document, { row = DEFAULT_ROW } = {}) {
    const { doc, view } = getDocView(target);
    const drawn = el => {
      const b = el.getBoundingClientRect();
      const style = view.getComputedStyle(el);
      return b.width > 0 && b.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' &&
        (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    };

    const hits = [...target.querySelectorAll('button,a[href],[role="button"],[role="menuitem"],[role="tab"]')]
      .filter(el => drawn(el) && !isIgnoredDescendant(el, target));

    const issues = [];
    hits.forEach((el, i) => {
      const index = i + 1;
      if (!hasAccessibleName(el, doc)) {
        issues.push({ index, code: 'name', element: el });
      }
      const floatRes = detectFloatingIsland(el, doc, view);
      if (floatRes.floating) {
        issues.push({ index, code: 'floating', reason: floatRes.reason, element: el });
      }
    });

    let rows = 0;
    const bars = [...target.querySelectorAll(row)];
    if (target.matches?.(row)) bars.unshift(target);
    for (const bar of bars) {
      if (isIgnoredDescendant(bar, target)) continue;
      if (bars.some(outer => outer !== bar && outer.contains(bar))) continue;
      if (!drawn(bar) || bar.closest?.('[role="menu"]')) continue;
      const lines = [];
      for (const el of hits) {
        if (!bar.contains(el) || el.closest?.('[role="menu"]')) continue;
        if (!el.matches?.('[data-nd-symbol]') && (el.innerText?.trim() || !el.querySelector?.('svg,img'))) continue;
        const b = el.getBoundingClientRect();
        let line = lines.find(l => Math.min(l.bottom, b.bottom) - Math.max(l.y, b.top) > Math.min(l.h, b.height) / 2);
        if (!line) {
          line = { y: b.top, bottom: b.bottom, h: b.height, count: 0 };
          lines.push(line);
        }
        line.count++;
      }
      for (const line of lines) {
        rows++;
        if (line.count > 3) issues.push({ row: rows, code: 'count', count: line.count, bar });
      }
    }

    return { ok: issues.length === 0, total: hits.length, rows, issues };
  }

  function inspect(target = document, {
    min = 24,
    tolerance = 1.5,
    anchorTolerance = 1,
    row = DEFAULT_ROW,
    probeToggles = false,
    anchorSelector = '[data-nd-toggle]'
  } = {}) {
    const { doc, view } = getDocView(target);

    const drawn = el => {
      const b = el.getBoundingClientRect();
      const style = view.getComputedStyle(el);
      return b.width > 0 && b.height > 0 && style.visibility === 'visible' &&
        (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    };

    // 识别顶部吸顶/固定导航栏，避免把已经滚入顶栏背后的旧元素误判为“边缘被遮挡”。
    const stickyHeaders = [...doc.querySelectorAll('header,[role="banner"]')].filter(h => {
      const st = view.getComputedStyle(h);
      const r = h.getBoundingClientRect();
      return (st.position === 'sticky' || st.position === 'fixed') && r.top <= 2 && r.bottom > 0 && r.height < view.innerHeight * 0.35;
    });
    const stickyBottom = el => {
      let top = 0;
      for (const h of stickyHeaders) {
        if (!h.contains(el)) top = Math.max(top, h.getBoundingClientRect().bottom);
      }
      return top;
    };

    const visible = el => {
      const b = el.getBoundingClientRect();
      return drawn(el) && b.left < view.innerWidth && b.top < view.innerHeight && b.right > 0 && b.bottom > stickyBottom(el);
    };

    const hits = [...target.querySelectorAll('button,a[href],[role="button"],[role="menuitem"],[role="tab"]')]
      .filter(el => visible(el) && !isIgnoredDescendant(el, target));
    const issues = [];
    const items = [];

    hits.forEach((el, i) => {
      const b = el.getBoundingClientRect();
      const index = i + 1;
      const report = (code, extra = {}) => issues.push({ index, code, ...extra });
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      const item = { index, x: round(b.left), y: round(b.top), width: round(b.width), height: round(b.height) };
      items.push(item);

      if (!hasAccessibleName(el, doc)) report('name');
      if (b.width < min || b.height < min) report('size', { width: item.width, height: item.height });

      const floatRes = detectFloatingIsland(el, doc, view);
      if (floatRes.floating) report('floating', { reason: floatRes.reason });

      if (el.dataset?.ndAnchorDrift) {
        report('anchor-shift', { drift: el.dataset.ndAnchorDrift });
      }

      if (!el.matches(':disabled,[aria-disabled="true"]')) {
        const minY = stickyBottom(el);
        const samples = [
          [cx, cy],
          [b.left + 2, cy],
          [b.right - 2, cy],
          [cx, b.top + 2],
          [cx, b.bottom - 2]
        ];
        item.misses = [];
        samples.forEach(([x, y], spot) => {
          if (x < 0 || y < minY || x >= view.innerWidth || y >= view.innerHeight) return;
          if (!el.contains(doc.elementFromPoint(x, y))) item.misses.push(spot);
        });
        if (item.misses.includes(0)) report('center');
        else if (item.misses.length) report('edge', { misses: item.misses });
      }

      const svg = el.querySelector('svg');
      if (svg && !el.innerText?.trim() && drawn(svg)) {
        const m = svg.getScreenCTM?.();
        const a = svg.getBBox?.();
        if (m && a && a.width && a.height) {
          const point = new DOMPoint(a.x + a.width / 2, a.y + a.height / 2).matrixTransform(m);
          const dx = round(point.x - cx);
          const dy = round(point.y - cy);
          item.ink = { dx, dy };
          if (Math.max(Math.abs(dx), Math.abs(dy)) > tolerance) report('ink', { dx, dy });
        }
      }
    });

    let rows = 0;
    const bars = [...target.querySelectorAll(row)];
    if (target.matches?.(row)) bars.unshift(target);
    for (const bar of bars) {
      if (isIgnoredDescendant(bar, target)) continue;
      if (bars.some(outer => outer !== bar && outer.contains(bar))) continue;
      if (!visible(bar) || bar.closest('[role="menu"]')) continue;
      const lines = [];
      for (const el of hits) {
        if (!bar.contains(el) || el.closest('[role="menu"]')) continue;
        if (!el.matches('[data-nd-symbol]') && (el.innerText?.trim() || !el.querySelector('svg,img'))) continue;
        const b = el.getBoundingClientRect();
        let line = lines.find(l => Math.min(l.bottom, b.bottom) - Math.max(l.y, b.top) > Math.min(l.h, b.height) / 2);
        if (!line) {
          line = { y: b.top, bottom: b.bottom, h: b.height, count: 0 };
          lines.push(line);
        }
        line.count++;
      }
      for (const line of lines) {
        rows++;
        if (line.count > 3) issues.push({ row: rows, code: 'count', count: line.count });
      }
    }

    const toggles = [];
    if (probeToggles) {
      const candidates = hits.filter(el =>
        el.matches?.(TOGGLE_SELECTOR) && !el.matches(':disabled,[aria-disabled="true"]')
      );
      for (const el of candidates) {
        const index = hits.indexOf(el) + 1;
        const panel = findControlledPanel(el, doc);
        const before = el.getBoundingClientRect();
        const initialExpanded = el.getAttribute?.('aria-expanded') ?? null;
        const initialPanelHidden = readPanelHidden(panel);

        el.click();
        const afterOpen = el.getBoundingClientRect();
        const afterFirst = el.getAttribute?.('aria-expanded') ?? null;
        const panelAfterFirst = readPanelHidden(panel);

        el.click();
        const afterClose = el.getBoundingClientRect();
        const afterSecond = el.getAttribute?.('aria-expanded') ?? null;
        const panelAfterSecond = readPanelHidden(panel);

        const openDx = round(afterOpen.left - before.left);
        const openDy = round(afterOpen.top - before.top);
        const closeDx = round(afterClose.left - before.left);
        const closeDy = round(afterClose.top - before.top);
        const maxDelta = round(Math.max(Math.abs(openDx), Math.abs(openDy), Math.abs(closeDx), Math.abs(closeDy)));

        const checkAnchor = el.matches?.(anchorSelector);
        const anchorOk = !checkAnchor || maxDelta <= anchorTolerance;
        const toggled = (afterFirst !== initialExpanded) || (panel !== null && panelAfterFirst !== initialPanelHidden);
        const reversibleOk = Boolean(toggled && afterSecond === initialExpanded && (panel === null || panelAfterSecond === initialPanelHidden));

        toggles.push({ index, anchorOk, reversibleOk, dx: openDx, dy: openDy, maxDelta });
        if (!anchorOk) issues.push({ index, code: 'anchor-shift', dx: openDx, dy: openDy, maxDelta });
        if (!reversibleOk) issues.push({ index, code: 'toggle-irreversible', initialExpanded, afterFirst, afterSecond });
      }
    }

    return {
      version: 2,
      viewport: [view.innerWidth, view.innerHeight],
      rows,
      total: hits.length,
      items,
      toggles,
      issues
    };
  }

  async function inspectAsync(target = document, options = {}) {
    const {
      anchorTolerance = 1,
      probeToggles = true,
      anchorSelector = '[data-nd-toggle]',
      ...rest
    } = options;
    const report = inspect(target, { ...rest, anchorTolerance, anchorSelector, probeToggles: false });
    if (!probeToggles) return report;

    const { doc, view } = getDocView(target);
    const visible = el => {
      const b = el.getBoundingClientRect();
      const style = view.getComputedStyle(el);
      return b.width > 0 && b.height > 0 && style.visibility === 'visible' &&
        b.left < view.innerWidth && b.top < view.innerHeight && b.right > 0 && b.bottom > 0 &&
        (!el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    };
    const hits = [...target.querySelectorAll('button,a[href],[role="button"],[role="menuitem"],[role="tab"]')]
      .filter(el => visible(el) && !isIgnoredDescendant(el, target));
    const candidates = hits.filter(el =>
      el.matches?.(TOGGLE_SELECTOR) && !isElementBlocked(el)
    );

    for (const el of candidates) {
      if (!el.isConnected || isElementBlocked(el)) continue;
      const index = hits.indexOf(el) + 1;
      const panel = findControlledPanel(el, doc);
      const before = el.getBoundingClientRect();
      const initialExpanded = el.getAttribute?.('aria-expanded') ?? null;
      const initialPanelHidden = readPanelHidden(panel);

      el.click();
      await waitFrames(view);
      const afterOpen = el.getBoundingClientRect();
      const afterFirst = el.getAttribute?.('aria-expanded') ?? null;
      const panelAfterFirst = readPanelHidden(panel);

      const escaped = isElementBlocked(el);
      if (escaped) {
        doc.dispatchEvent(new (view.KeyboardEvent || KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
      } else {
        el.click();
      }
      await waitFrames(view);
      const afterClose = el.getBoundingClientRect();
      const afterSecond = el.getAttribute?.('aria-expanded') ?? null;
      const panelAfterSecond = readPanelHidden(panel);

      const openDx = round(afterOpen.left - before.left);
      const openDy = round(afterOpen.top - before.top);
      const closeDx = round(afterClose.left - before.left);
      const closeDy = round(afterClose.top - before.top);
      const maxDelta = round(Math.max(Math.abs(openDx), Math.abs(openDy), Math.abs(closeDx), Math.abs(closeDy)));

      const checkAnchor = el.matches?.(anchorSelector);
      const anchorOk = !checkAnchor || maxDelta <= anchorTolerance;
      const toggled = (afterFirst !== initialExpanded) || (panel !== null && panelAfterFirst !== initialPanelHidden);
      const reversibleOk = Boolean(toggled && afterSecond === initialExpanded && (panel === null || panelAfterSecond === initialPanelHidden));

      report.toggles.push({ index, anchorOk, reversibleOk, escaped, dx: openDx, dy: openDy, maxDelta });
      if (!anchorOk) report.issues.push({ index, code: 'anchor-shift', dx: openDx, dy: openDy, maxDelta });
      if (!reversibleOk) report.issues.push({ index, code: 'toggle-irreversible', initialExpanded, afterFirst, afterSecond });
    }
    return report;
  }

  inspect.inspectAsync = inspectAsync;
  inspect.checkAnchorShift = checkAnchorShift;
  inspect.checkAnchorShiftAsync = checkAnchorShiftAsync;
  inspect.checkToggleReversible = checkToggleReversible;
  inspect.checkToggleReversibleAsync = checkToggleReversibleAsync;
  inspect.checkFloatingIslands = checkFloatingIslands;

  root.inspect = inspect;
  root.inspectAsync = inspectAsync;
  root.issueNames = Object.freeze({
    count: '同排功能图标超过三个',
    name: '未找到可读名称',
    size: '可点热区偏小',
    center: '中心点被遮挡',
    edge: '边缘点击落空',
    ink: '图标视觉中心偏移',
    'anchor-shift': '开合锚点发生位移（>1px）',
    'toggle-irreversible': '开合按钮二次点击未能回到初始状态',
    floating: '画布/主面存在未声明容器归属的悬浮孤岛控件'
  });
})(window.NovenDesign = window.NovenDesign || {});
