/* Noven Design · 零依赖底层交互原语
 * 包含：输入法保护 / 分离式可靠写入器 / 刚体安全拖动 / 副本导出 /
 *       开合锚点状态机 (ToggleAnchor) / 焦点归位 (FocusRestore) / 用户焦点锁 (UserFocusLock)
 * 任何前端框架或原生项目均可直接引入，不扫描全局、不偷跑后台任务。 */
(function (root) {
  'use strict';

  const round = n => Math.round(n * 10) / 10;

  function readRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    const r = el.getBoundingClientRect();
    if (!r || typeof r.left !== 'number' || typeof r.top !== 'number') return null;
    return { left: r.left, top: r.top, width: r.width || 0, height: r.height || 0 };
  }

  function isElementUsableForFocus(el) {
    if (!el || typeof el.focus !== 'function') return false;
    if (el.isConnected === false) return false;
    if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') return false;
    if (el.hidden || el.closest?.('[hidden]')) return false;
    if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
    const view = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (view && typeof view.getComputedStyle === 'function') {
      try {
        const st = view.getComputedStyle(el);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
      } catch {
        // 忽略非标准节点计算样式异常
      }
    }
    if (typeof el.getClientRects === 'function') {
      const rects = el.getClientRects();
      if (rects && rects.length === 0) return false;
    }
    return true;
  }

  function safeFocus(el, preventScroll = true) {
    if (!el || typeof el.focus !== 'function') return false;
    try {
      el.focus({ preventScroll });
    } catch {
      el.focus();
    }
    return true;
  }

  // [设计意图] 选字回车归输入法，下一次普通回车立即确认。使用真实组合事件与松键判断，不靠固定延时猜。
  function confirmInput(input, confirm) {
    const scope = new AbortController();
    const config = { capture: true, signal: scope.signal };
    let composing = false, held = false, ending = false, expiry;
    function releaseEnding() { clearTimeout(expiry); ending = false; }

    input.addEventListener('compositionstart', () => { composing = true; releaseEnding(); }, config);
    input.addEventListener('compositionend', () => {
      composing = false;
      releaseEnding();
      ending = true;
      expiry = setTimeout(releaseEnding, 0);
    }, config);
    input.addEventListener('keydown', event => {
      const closing = ending;
      releaseEnding();
      if (event.key !== 'Enter' && event.code !== 'Enter' && event.code !== 'NumpadEnter') return;
      event.stopPropagation();
      const waiting = held;
      held = true;
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (closing) { event.preventDefault(); return; }
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (!waiting && !event.repeat) confirm(event);
    }, config);
    input.addEventListener('keyup', event => {
      releaseEnding();
      if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') held = false;
    }, config);
    input.addEventListener('blur', () => { composing = held = false; releaseEnding(); }, config);
    return () => { releaseEnding(); scope.abort(); };
  }

  // [设计意图] 故障隔离写入器：不同维度（如主数据 vs 布局）各自独占实例，按版本确认回执，失败不伪装成功。
  function writer({ initial, save, changed = () => {}, lockOnFailure = false }) {
    const copy = value => structuredClone(value);
    let draft = copy(initial), revision = 0, ack = 0, busy = false, failed = false, stopped = false;
    const state = () => ({
      revision, ack, busy, failed, dirty: revision !== ack,
      locked: stopped || (failed && lockOnFailure),
      phase: failed ? (busy ? 'retrying' : 'failed') : busy ? 'saving' : 'ready'
    });
    const notify = () => { if (!stopped) changed(state()); };
    async function write() {
      if (busy || stopped || revision === ack) return;
      const target = revision, snapshot = copy(draft);
      busy = true;
      notify();
      try {
        const receipt = await save(snapshot, target);
        if (receipt?.revision !== target) throw new Error('写入尚未获得对应版本确认');
        ack = target;
        failed = false;
      } catch {
        failed = true;
      } finally {
        busy = false;
      }
      if (!failed && revision !== ack) return write();
      notify();
    }
    return {
      state,
      read: () => copy(draft),
      set(value) {
        if (state().locked) return false;
        draft = copy(value);
        revision++;
        if (busy || failed) notify(); else void write();
        return true;
      },
      retry() {
        if (!failed || busy || stopped) return false;
        void write();
        return true;
      },
      close() { stopped = true; }
    };
  }

  // [设计意图] 越过阈值才算拖动，取消与失焦干净回位，抬手绝不误触发点击。
  function drag(el, { start, move, finish, cancel, threshold = 5 }) {
    const life = new AbortController();
    const on = (type, fn) => el.addEventListener(type, fn, { signal: life.signal });
    let active, suppress = false;
    function end(abort) {
      if (!active) return;
      const { id, moved, stop } = active;
      active = null;
      stop.abort();
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
      suppress = moved || abort;
      if (abort) cancel?.();
      else if (moved) finish?.();
    }
    on('pointerdown', e => {
      if (active || !e.isPrimary || e.button !== 0) return;
      suppress = false;
      if (start?.(e) === false) return;
      const stop = new AbortController();
      active = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, stop };
      el.setPointerCapture(e.pointerId);
      window.addEventListener('blur', () => end(true), { signal: stop.signal });
      document.addEventListener('keydown', key => {
        if (key.key === 'Escape') { key.preventDefault(); end(true); }
      }, { capture: true, signal: stop.signal });
    });
    function update(e) {
      if (active?.id !== e.pointerId) return;
      const dx = e.clientX - active.x, dy = e.clientY - active.y;
      if (!active.moved && Math.hypot(dx, dy) < threshold) return;
      active.moved = true;
      move(dx, dy, e);
    }
    on('pointermove', update);
    on('pointerup', e => { if (active?.id === e.pointerId) { update(e); end(false); } });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      on(type, e => { if (e.pointerId === active?.id) end(true); });
    }
    el.addEventListener('click', e => {
      if (suppress && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); }
      suppress = false;
    }, { capture: true, signal: life.signal });
    return () => { end(true); life.abort(); };
  }

  function download(name, contents, mime = 'text/plain;charset=utf-8') {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([contents], { type: mime }));
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // [设计意图] 浮层/搜索/设置打开前记录触发器，关闭后把焦点归还给原触发器；原元素不可见时安全回退。
  function FocusRestore({ fallback = null, preventScroll = true, doc = (typeof document !== 'undefined' ? document : null) } = {}) {
    let saved = null;

    function resolveCandidate(candidate) {
      if (!candidate) return null;
      if (typeof candidate === 'function') return candidate();
      if (typeof candidate === 'string') return doc?.querySelector?.(candidate) || null;
      return candidate;
    }

    function capture(trigger) {
      const target = trigger !== undefined ? trigger : doc?.activeElement || null;
      saved = target && target !== doc?.body ? target : (trigger || null);
      return saved;
    }

    function restore(overrideFallback) {
      const primary = saved;
      saved = null;
      if (isElementUsableForFocus(primary)) {
        safeFocus(primary, preventScroll);
        return { restored: true, target: primary, usedFallback: false };
      }
      const fb = resolveCandidate(overrideFallback) || resolveCandidate(fallback);
      if (isElementUsableForFocus(fb)) {
        safeFocus(fb, preventScroll);
        return { restored: true, target: fb, usedFallback: true };
      }
      return { restored: false, target: null, usedFallback: false };
    }

    return {
      capture,
      restore,
      current: () => saved,
      clear: () => { saved = null; }
    };
  }

  // [设计意图] 开合锚点与原地可逆状态机：二次点击同一锚点必收回、Esc/点外收回、同步 aria-expanded，并检验锚点主轴坐标不位移。
  function ToggleAnchor(anchorOrOpts, maybePanel, maybeOpts) {
    let anchor, panel, opts;
    if (anchorOrOpts && typeof anchorOrOpts === 'object' && 'anchor' in anchorOrOpts && maybePanel === undefined) {
      anchor = anchorOrOpts.anchor;
      panel = anchorOrOpts.panel;
      opts = anchorOrOpts;
    } else {
      anchor = anchorOrOpts;
      panel = maybePanel;
      opts = maybeOpts || {};
    }
    if (!anchor) throw new TypeError('ToggleAnchor 需要指定开合锚点元素');

    const {
      axis = 'both',
      tolerance = 1,
      closeOnOutside = true,
      closeOnEsc = true,
      restoreFocus = true,
      fallbackFocus = null,
      initialOpen = false,
      onChange,
      onAnchorShift,
      doc = anchor.ownerDocument || (typeof document !== 'undefined' ? document : null)
    } = opts;

    const life = new AbortController();
    const focusManager = FocusRestore({ fallback: fallbackFocus, doc });
    let openState = false;
    let activeScope = null;
    let lastShift = { dx: 0, dy: 0, drifted: false, axis };

    anchor.setAttribute?.('data-nd-toggle', anchor.getAttribute?.('data-nd-toggle') || '');
    anchor.setAttribute?.('aria-expanded', 'false');
    if (panel?.id && !anchor.getAttribute?.('aria-controls')) {
      anchor.setAttribute?.('aria-controls', panel.id);
    }
    if (panel && !initialOpen) {
      panel.hidden = true;
      if (panel.dataset) delete panel.dataset.ndOpen;
    }

    function measureAnchorShift(before, phase) {
      const after = readRect(anchor);
      if (!before || !after) {
        lastShift = { dx: 0, dy: 0, drifted: false, axis, phase };
        return lastShift;
      }
      const dx = round(after.left - before.left);
      const dy = round(after.top - before.top);
      const axisDelta = axis === 'x' ? Math.abs(dx) : axis === 'y' ? Math.abs(dy) : Math.max(Math.abs(dx), Math.abs(dy));
      const drifted = axisDelta > tolerance;
      lastShift = { dx, dy, drifted, axis, phase };
      if (anchor.dataset) {
        if (drifted) anchor.dataset.ndAnchorDrift = `${dx},${dy}`;
        else delete anchor.dataset.ndAnchorDrift;
      }
      if (drifted) onAnchorShift?.(lastShift, anchor);
      return lastShift;
    }

    function detachActive() {
      if (!activeScope) return;
      activeScope.abort();
      activeScope = null;
    }

    function close({ restore = restoreFocus, reason = 'manual' } = {}) {
      if (!openState) return false;
      const before = readRect(anchor);
      detachActive();
      openState = false;
      anchor.setAttribute?.('aria-expanded', 'false');
      if (panel) {
        panel.hidden = true;
        if (panel.dataset) delete panel.dataset.ndOpen;
      }
      onChange?.(false, { reason, anchor, panel, shift: lastShift });
      measureAnchorShift(before, 'close');
      if (restore) focusManager.restore();
      else focusManager.clear();
      return true;
    }

    function open({ reason = 'manual' } = {}) {
      if (openState) return false;
      const before = readRect(anchor);
      focusManager.capture(anchor);
      openState = true;
      anchor.setAttribute?.('aria-expanded', 'true');
      if (panel) {
        panel.hidden = false;
        if (panel.dataset) panel.dataset.ndOpen = 'true';
      }
      onChange?.(true, { reason, anchor, panel, shift: lastShift });
      measureAnchorShift(before, 'open');

      if (doc && (closeOnEsc || closeOnOutside)) {
        activeScope = new AbortController();
        if (closeOnEsc) {
          doc.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
              event.preventDefault?.();
              close({ restore: true, reason: 'escape' });
            }
          }, { capture: true, signal: activeScope.signal });
        }
        if (closeOnOutside) {
          doc.addEventListener('pointerdown', event => {
            const target = event.target;
            const inAnchor = anchor === target || anchor.contains?.(target);
            const inPanel = panel && (panel === target || panel.contains?.(target));
            if (!inAnchor && !inPanel) {
              close({ restore: false, reason: 'outside' });
            }
          }, { capture: true, signal: activeScope.signal });
        }
      }
      return true;
    }

    function toggle(reason = 'click') {
      return openState ? close({ restore: restoreFocus, reason }) : open({ reason });
    }

    anchor.addEventListener('click', () => {
      if (anchor.disabled || anchor.getAttribute?.('aria-disabled') === 'true') return;
      toggle('click');
    }, { signal: life.signal });

    if (initialOpen) open({ reason: 'init' });

    function destroy() {
      detachActive();
      life.abort();
      focusManager.clear();
    }

    return {
      open,
      close,
      toggle,
      isOpen: () => openState,
      lastShift: () => ({ ...lastShift }),
      anchor,
      panel,
      destroy,
      dispose: destroy
    };
  }

  // [设计意图] 用户焦点锁：用户主动接管工作区/视窗时加锁，后台事件只能发轻通知，禁抢焦点或擅自切换视窗。
  function UserFocusLock({ onNotify, onLockChange } = {}) {
    let seq = 0;
    const locks = [];
    const notices = [];
    const bindings = new Set();

    function current() {
      return locks.length ? { ...locks[locks.length - 1] } : null;
    }

    function isLocked(exceptOwner) {
      if (exceptOwner === undefined || exceptOwner === null) return locks.length > 0;
      return locks.some(item => item.owner !== exceptOwner);
    }

    function notifyChange() {
      onLockChange?.({ locked: locks.length > 0, count: locks.length, current: current() });
    }

    function release(tokenOrOwner) {
      if (tokenOrOwner === undefined || tokenOrOwner === null) return false;
      const before = locks.length;
      if (typeof tokenOrOwner === 'object' && typeof tokenOrOwner.id === 'number') {
        const idx = locks.findIndex(item => item.id === tokenOrOwner.id);
        if (idx >= 0) locks.splice(idx, 1);
      } else {
        for (let i = locks.length - 1; i >= 0; i--) {
          if (locks[i].id === tokenOrOwner || locks[i].owner === tokenOrOwner) {
            locks.splice(i, 1);
          }
        }
      }
      if (locks.length !== before) {
        notifyChange();
        return true;
      }
      return false;
    }

    function acquire(owner, { reason = 'user-active', surface = null } = {}) {
      if (owner === undefined || owner === null || owner === '') {
        throw new TypeError('UserFocusLock.acquire 需要指定锁归属标识 owner');
      }
      const entry = { id: ++seq, owner, reason, surface, at: Date.now() };
      locks.push(entry);
      notifyChange();
      let released = false;
      return {
        id: entry.id,
        owner: entry.owner,
        release() {
          if (released) return false;
          released = true;
          return release(entry.id);
        }
      };
    }

    function guard(action, { source = 'background', owner = null, message = '', detail = null, force = false } = {}) {
      if (force || !isLocked(owner)) {
        const result = typeof action === 'function' ? action() : undefined;
        return { allowed: true, result, blockedBy: null, notice: null };
      }
      const blockedBy = current();
      const notice = {
        id: ++seq,
        source,
        message: message || `后台操作（${source}）已转为静默提醒，当前工作区焦点保持不变`,
        detail,
        blockedBy,
        at: Date.now()
      };
      notices.push(notice);
      onNotify?.(notice);
      return { allowed: false, result: undefined, blockedBy, notice };
    }

    function bindElement(el, owner, { reason = 'user-focus', surface = null } = {}) {
      if (!el || typeof el.addEventListener !== 'function') {
        throw new TypeError('UserFocusLock.bindElement 需要有效的 DOM 元素');
      }
      const scope = new AbortController();
      let handle = null;
      const enter = () => {
        if (!handle) handle = acquire(owner, { reason, surface: surface || el });
      };
      const leave = event => {
        const next = event?.relatedTarget;
        if (next && (next === el || el.contains?.(next))) return;
        if (handle) {
          handle.release();
          handle = null;
        }
      };
      el.addEventListener('focusin', enter, { signal: scope.signal });
      el.addEventListener('pointerdown', enter, { signal: scope.signal });
      el.addEventListener('focusout', leave, { signal: scope.signal });

      const unbind = () => {
        scope.abort();
        if (handle) {
          handle.release();
          handle = null;
        }
        bindings.delete(unbind);
      };
      bindings.add(unbind);
      return unbind;
    }

    function clear() {
      for (const unbind of [...bindings]) unbind();
      if (locks.length) {
        locks.length = 0;
        notifyChange();
      }
      notices.length = 0;
    }

    return {
      acquire,
      lock: acquire,
      release,
      isLocked,
      current,
      guard,
      bindElement,
      pendingNotifications: () => notices.map(n => ({ ...n })),
      drainNotifications: () => notices.splice(0, notices.length),
      clear,
      destroy: clear
    };
  }

  Object.assign(root, {
    confirmInput,
    writer,
    drag,
    download,
    ToggleAnchor,
    FocusRestore,
    UserFocusLock
  });
})(window.NovenDesign = window.NovenDesign || {});
