/* Noven Design · 共享几何变形契约（零外部依赖，FLIP + Web Animations API）
 * 提供 4 种标准空间转场原语：
 *   1. list  - 纵轴列表重排 / 增删
 *   2. swap  - 横轴模式 / 槽位换位
 *   3. depth - 纵深展开 / 收拢（如原位新建分裂、对象展开成编辑器）
 *   4. flip  - 铭牌 / 状态卡原位翻牌
 * 自动读取 --nd-* 动效令牌并严格遵守 prefers-reduced-motion；交互流程永不阻塞在动画结束上。 */
(function (root) {
  'use strict';

  function parseMs(raw, fallback) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
    const str = String(raw || '').trim();
    if (!str) return fallback;
    const n = parseFloat(str);
    if (!Number.isFinite(n)) return fallback;
    return str.endsWith('ms') ? Math.max(0, n) : Math.max(0, n * 1000);
  }

  function reducedMotion(el) {
    const win = el?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return true;
    const target = el || win?.document?.body || win?.document?.documentElement;
    if (target && typeof win?.getComputedStyle === 'function') {
      const token = win.getComputedStyle(target).getPropertyValue('--nd-t-panel').trim();
      if (token && parseMs(token, 1) === 0) return true;
    }
    return false;
  }

  function readTokenMotion(el, durationToken, fallbackMs, explicitDuration, explicitEasing) {
    const win = el?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    const host = el || win?.document?.body || win?.document?.documentElement;
    let duration = fallbackMs;
    let easing = 'ease-out';
    if (host && typeof win?.getComputedStyle === 'function') {
      const st = win.getComputedStyle(host);
      duration = parseMs(st.getPropertyValue(durationToken), fallbackMs);
      const tokenEase = st.getPropertyValue('--nd-ease-out').trim();
      if (tokenEase) easing = tokenEase;
    }
    if (explicitDuration !== undefined) duration = parseMs(explicitDuration, duration);
    if (explicitEasing) easing = explicitEasing;
    return { duration, easing };
  }

  function measure(elOrRect) {
    if (!elOrRect) return null;
    if (typeof elOrRect.getBoundingClientRect === 'function') {
      const r = elOrRect.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    if (typeof elOrRect.left === 'number' && typeof elOrRect.top === 'number') {
      return {
        left: elOrRect.left,
        top: elOrRect.top,
        width: elOrRect.width || 0,
        height: elOrRect.height || 0
      };
    }
    return null;
  }

  function runAnim(el, keyframes, options) {
    if (!el || typeof el.animate !== 'function' || options.duration <= 0) return null;
    try {
      return el.animate(keyframes, options);
    } catch {
      return null;
    }
  }

  function waitAll(animations) {
    const active = animations.filter(a => a && a.finished);
    if (!active.length) return Promise.resolve();
    return Promise.all(active.map(a => a.finished.catch(() => {}))).then(() => {});
  }

  function collectItems(container, selector) {
    if (Array.isArray(container)) return container.slice();
    if (!container) return [];
    if (selector && typeof container.querySelectorAll === 'function') {
      return [...container.querySelectorAll(selector)];
    }
    return container.children ? [...container.children] : [];
  }

  // 1. list：纵轴列表重排 / 增删（FLIP 连续位移，新增项克制纵轴入场）
  function list(container, mutate, { selector, duration, easing, enterOffset = 8 } = {}) {
    const beforeItems = collectItems(container, selector);
    const beforeMap = new Map();
    for (const item of beforeItems) {
      const r = measure(item);
      if (r && r.width > 0 && r.height > 0) beforeMap.set(item, r);
    }

    if (typeof mutate === 'function') mutate();

    const afterItems = collectItems(container, selector);
    const refEl = afterItems[0] || (Array.isArray(container) ? null : container);
    if (reducedMotion(refEl)) {
      return { moved: 0, added: 0, reduced: true, animations: [], finished: Promise.resolve() };
    }

    const timing = readTokenMotion(refEl, '--nd-t-switch', 180, duration, easing);
    const animations = [];
    let moved = 0;
    let added = 0;

    for (const item of afterItems) {
      const last = measure(item);
      if (!last || last.width <= 0 || last.height <= 0) continue;
      const first = beforeMap.get(item);
      if (first) {
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          moved++;
          const anim = runAnim(item, [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' }
          ], { duration: timing.duration, easing: timing.easing });
          if (anim) animations.push(anim);
        }
      } else {
        added++;
        const anim = runAnim(item, [
          { opacity: 0, transform: `translate3d(0, ${-enterOffset}px, 0)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ], { duration: timing.duration, easing: timing.easing });
        if (anim) animations.push(anim);
      }
    }

    return { moved, added, reduced: false, animations, finished: waitAll(animations) };
  }

  // 2. swap：横轴模式 / 槽位换位（支持节点原位互换与横轴槽位切入）
  function swap(container, mutate, { selector, direction = 1, distance = 18, duration, easing } = {}) {
    const beforeItems = collectItems(container, selector);
    const byNode = new Map();
    const byKey = new Map();
    for (const item of beforeItems) {
      const r = measure(item);
      if (!r || r.width <= 0 || r.height <= 0) continue;
      byNode.set(item, r);
      const key = item.getAttribute?.('data-nd-morph-key');
      if (key) byKey.set(key, r);
    }

    if (typeof mutate === 'function') mutate();

    const afterItems = collectItems(container, selector);
    const refEl = afterItems[0] || (Array.isArray(container) ? null : container);
    if (reducedMotion(refEl)) {
      return { swapped: 0, reduced: true, animations: [], finished: Promise.resolve() };
    }

    const timing = readTokenMotion(refEl, '--nd-t-switch', 180, duration, easing);
    const animations = [];
    let swapped = 0;

    for (const item of afterItems) {
      const last = measure(item);
      if (!last || last.width <= 0 || last.height <= 0) continue;
      const key = item.getAttribute?.('data-nd-morph-key');
      const first = byNode.get(item) || (key ? byKey.get(key) : null);
      if (first) {
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        const sx = last.width ? first.width / last.width : 1;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(sx - 1) > 0.02) {
          swapped++;
          const anim = runAnim(item, [
            { transformOrigin: 'top left', transform: `translate3d(${dx}px, ${dy}px, 0) scaleX(${sx})` },
            { transformOrigin: 'top left', transform: 'translate3d(0, 0, 0) scaleX(1)' }
          ], { duration: timing.duration, easing: timing.easing });
          if (anim) animations.push(anim);
        }
      } else {
        swapped++;
        const offset = (direction >= 0 ? 1 : -1) * Math.abs(distance);
        const anim = runAnim(item, [
          { opacity: 0.25, transform: `translate3d(${offset}px, 0, 0)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ], { duration: timing.duration, easing: timing.easing });
        if (anim) animations.push(anim);
      }
    }

    return { swapped, reduced: false, animations, finished: waitAll(animations) };
  }

  // 3. depth：纵深展开 / 收拢（共享源与目标真实几何边界，禁止用独立淡入缩放冒充连续变形）
  function depth(fromElOrRect, toElOrMutate, maybeOpts) {
    let targetEl = null;
    let mutate = null;
    let opts = maybeOpts || {};

    if (typeof toElOrMutate === 'function') {
      targetEl = fromElOrRect;
      mutate = toElOrMutate;
    } else {
      targetEl = toElOrMutate;
      mutate = opts.mutate || null;
    }

    const fromRect = measure(fromElOrRect);
    if (typeof mutate === 'function') mutate();
    const toRect = measure(targetEl);

    if (!fromRect || !toRect || toRect.width <= 0 || toRect.height <= 0 || reducedMotion(targetEl)) {
      return { from: fromRect, to: toRect, reduced: reducedMotion(targetEl), animations: [], finished: Promise.resolve() };
    }

    const timing = readTokenMotion(targetEl, '--nd-t-panel', 220, opts.duration, opts.easing);
    const dx = fromRect.left - toRect.left;
    const dy = fromRect.top - toRect.top;
    const sx = Math.max(0.05, fromRect.width / toRect.width);
    const sy = Math.max(0.05, fromRect.height / toRect.height);

    if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5 && Math.abs(sx - 1) <= 0.01 && Math.abs(sy - 1) <= 0.01) {
      return { from: fromRect, to: toRect, reduced: false, animations: [], finished: Promise.resolve() };
    }

    const anim = runAnim(targetEl, [
      { transformOrigin: 'top left', transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
      { transformOrigin: 'top left', transform: 'translate3d(0, 0, 0) scale(1, 1)' }
    ], { duration: timing.duration, easing: timing.easing });

    const animations = anim ? [anim] : [];
    return { from: fromRect, to: toRect, reduced: false, animations, finished: waitAll(animations) };
  }

  // 4. flip：铭牌 / 状态卡原位翻牌（两段半转，中点原子切换内容）
  function flip(el, mutate, { axis = 'x', perspective = 600, duration, easing } = {}) {
    if (!el || reducedMotion(el) || typeof el.animate !== 'function') {
      if (typeof mutate === 'function') mutate();
      return { axis, reduced: true, animations: [], finished: Promise.resolve() };
    }

    const timing = readTokenMotion(el, '--nd-t-snap', 160, duration, easing);
    const half = Math.max(40, Math.round(timing.duration / 2));
    const fn = axis === 'y' ? 'rotateY' : 'rotateX';
    const animations = [];

    const outAnim = runAnim(el, [
      { transform: `perspective(${perspective}px) ${fn}(0deg)`, opacity: 1 },
      { transform: `perspective(${perspective}px) ${fn}(86deg)`, opacity: 0.45 }
    ], { duration: half, easing: 'ease-in' });

    if (!outAnim) {
      if (typeof mutate === 'function') mutate();
      return { axis, reduced: false, animations: [], finished: Promise.resolve() };
    }

    animations.push(outAnim);
    let mutated = false;
    const applyOnce = () => {
      if (mutated) return;
      mutated = true;
      if (typeof mutate === 'function') mutate();
    };

    const finished = (outAnim.finished || Promise.resolve())
      .catch(() => {})
      .then(() => {
        applyOnce();
        const inAnim = runAnim(el, [
          { transform: `perspective(${perspective}px) ${fn}(-86deg)`, opacity: 0.45 },
          { transform: `perspective(${perspective}px) ${fn}(0deg)`, opacity: 1 }
        ], { duration: half, easing: timing.easing });
        if (!inAnim) return;
        animations.push(inAnim);
        return (inAnim.finished || Promise.resolve()).catch(() => {});
      });

    return { axis, reduced: false, animations, finished };
  }

  root.morph = { list, swap, depth, flip, reducedMotion, measure };
})(window.NovenDesign = window.NovenDesign || {});
