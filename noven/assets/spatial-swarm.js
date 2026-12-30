/**
 * Central Swarm Cursors & Live AI-Edit Visual Engine (`spatial-swarm.js`).
 *
 * Inspired by Joel Califa's Swarm / DhvanilPatel/swarm-cursors:
 * - Boids/flocking physics: each colored AI cursor has independent max speed,
 *   acceleration, arrival damping, and neighbor separation force.
 * - Zero-jank GPU `transform: translate3d(...)` + `pointer-events: none`
 *   (never blocks or steals the user's real mouse).
 * - 3 intuitive visual modes:
 *   1) Brand-green running perimeter beam (`.nv-ai-beam`) during active edits.
 *   2) Flowing blurred aurora mist (`.nv-ai-liquid-fog`) while binding a file view.
 *   3) Colorful Swarm Cursors + typewriter feedback on committed labels.
 *
 * [设计意图]
 * - 需求与理想：AI 修改画布时，用户能直观看到 AI 在哪张贴纸上执行编辑，消除等待黑盒感。
 * - 实际实现：同理想（独立 GPU transform 蜂群游标飞行 + 打字机反馈，pointer-events: none 不抢鼠标）。
 * - 取舍考量：虽不参与底层数据读写，但属于“AI 协作透明度”核心体验，绝非死代码或视觉冗余。
 * - 红线与升级条件：严禁以精简代码为由删除；升级替代方案须保留同等级实时可视反馈。
 */
(() => {
  if (window.NovenSwarm) return;

  // Inject self-contained GPU styles once into the spatial canvas document.
  const style = document.createElement('style');
  style.textContent = `
    .ai-liquid-fog .st-body {
      filter: blur(7px) saturate(1.18); opacity: .72;
      transition: filter var(--nv-dur-ceremony) ease, opacity var(--nv-dur-ceremony) ease;
    }
    .ai-liquid-fog::before {
      content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: 30;
      background:
        radial-gradient(60% 55% at 28% 35%, color-mix(in srgb, var(--nv-accent) 24%, transparent), transparent 72%),
        radial-gradient(55% 60% at 74% 68%, color-mix(in srgb, var(--nv-peer-blue) 20%, transparent), transparent 74%);
      animation: nv-swarm-fog var(--nv-dur-mist) ease-in-out infinite alternate;
    }
    @keyframes nv-swarm-fog {
      0% { transform: translate3d(-4%, -3%, 0) scale(1); opacity: .7; }
      100% { transform: translate3d(4%, 3%, 0) scale(1.06); opacity: 1; }
    }
    .ai-crossfade { animation: nv-swarm-reveal var(--nv-dur-settle) var(--nv-ease-breath); }
    @keyframes nv-swarm-reveal { from { filter: blur(5px); opacity: .55; } to { filter: blur(0); opacity: 1; } }
    .nv-swarm-layer {
      position: fixed; inset: 0; pointer-events: none; z-index: 420; overflow: hidden;
    }
    .nv-swarm-cursor {
      position: absolute; top: 0; left: 0; will-change: transform, opacity;
      pointer-events: none; display: flex; align-items: flex-start; gap: 4px;
      transition: opacity var(--nv-dur-panel) ease;
    }
    .nv-swarm-cursor svg {
      width: 20px; height: 20px; filter: drop-shadow(0 3px 6px color-mix(in srgb, var(--nv-photo-shade) 22%, transparent));
    }
    .nv-swarm-tag {
      margin-top: 12px; padding: 2px 7px; border-radius: 999px; font-size: 10.5px;
      font-weight: 600; color: var(--nv-photo-paper); white-space: nowrap; letter-spacing: .01em;
      box-shadow: 0 3px 10px color-mix(in srgb, var(--nv-photo-shade) 18%, transparent);
    }
    .nv-swarm-caret {
      display: inline-block; width: 2px; height: 1.05em; vertical-align: -2px;
      margin-left: 1px; border-radius: 1px; animation: nv-caret-blink var(--nv-dur-blink) steps(2) infinite;
    }
    @keyframes nv-caret-blink { 50% { opacity: .15; } }
  `;
  document.head.appendChild(style);

  const PALETTE = ['accent','peer-blue','peer-violet','peer-orange','peer-pink','peer-gold'].map(key => `var(--nv-${key})`);
  const layer = document.createElement('div');
  layer.className = 'nv-swarm-layer';
  document.body.appendChild(layer);

  /** Active boid cursor agents. */
  const agents = [];
  let rafId = 0;
  let colorIdx = 0;

  function pickEdgeSpawn() {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    const side = Math.floor(Math.random() * 4);
    if (side === 0) return { x: -36, y: Math.random() * h };
    if (side === 1) return { x: w + 36, y: Math.random() * h };
    if (side === 2) return { x: Math.random() * w, y: -36 };
    return { x: Math.random() * w, y: h + 36 };
  }

  function createCursorEl(color, label) {
    const el = document.createElement('div');
    el.className = 'nv-swarm-cursor';
    el.innerHTML =
      `<svg viewBox="0 0 24 24" fill="none">` +
      `<path d="M4.2 3.2L20.4 10.6L13.1 13.1L10.6 20.4L4.2 3.2Z" fill="${color}" stroke="var(--nv-photo-paper)" stroke-width="1.8" stroke-linejoin="round"/>` +
      `</svg>` +
      `<span class="nv-swarm-tag" style="background:${color}"></span>`;
    el.querySelector('.nv-swarm-tag').textContent = label;
    layer.appendChild(el);
    return el;
  }

  function spawnAgent(targetX, targetY, label, holdMs, onArrive) {
    const color = PALETTE[colorIdx++ % PALETTE.length];
    const start = pickEdgeSpawn();
    const exit = pickEdgeSpawn();
    const el = createCursorEl(color, label || 'AI');
    const speedFactor = 0.86 + Math.random() * 0.44;
    const agent = {
      el, color,
      x: start.x, y: start.y,
      vx: 0, vy: 0,
      tx: targetX, ty: targetY,
      exitX: exit.x, exitY: exit.y,
      maxSpeed: 24 * speedFactor,
      accel: 0.14 * speedFactor,
      damping: 0.78,
      phase: 'arrive', // arrive -> work -> exit
      holdMs: Math.max(140, holdMs || 320),
      arrivedAt: 0,
      onArrive,
    };
    agents.push(agent);
    if (!rafId) rafId = requestAnimationFrame(tick);
    return agent;
  }

  function tick(now) {
    rafId = 0;
    for (let i = agents.length - 1; i >= 0; i--) {
      const a = agents[i];
      const goalX = a.phase === 'exit' ? a.exitX : a.tx;
      const goalY = a.phase === 'exit' ? a.exitY : a.ty;

      // Steering toward target + subtle boid separation from neighboring cursors.
      let ax = (goalX - a.x) * a.accel;
      let ay = (goalY - a.y) * a.accel;
      for (let j = 0; j < agents.length; j++) {
        if (i === j) continue;
        const b = agents[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 1 && d2 < 2800) {
          const push = (1 - Math.sqrt(d2) / 53) * 1.4;
          ax += (dx / Math.sqrt(d2)) * push;
          ay += (dy / Math.sqrt(d2)) * push;
        }
      }

      a.vx = (a.vx + ax) * a.damping;
      a.vy = (a.vy + ay) * a.damping;
      const spd = Math.hypot(a.vx, a.vy);
      if (spd > a.maxSpeed) {
        a.vx = (a.vx / spd) * a.maxSpeed;
        a.vy = (a.vy / spd) * a.maxSpeed;
      }
      a.x += a.vx;
      a.y += a.vy;

      const dist = Math.hypot(goalX - a.x, goalY - a.y);
      if (a.phase === 'arrive' && dist < 10) {
        a.phase = 'work';
        a.arrivedAt = now;
        if (typeof a.onArrive === 'function') {
          try { a.onArrive(a); } catch {}
        }
      } else if (a.phase === 'work' && now - a.arrivedAt >= a.holdMs) {
        a.phase = 'exit';
        a.maxSpeed *= 1.35;
      } else if (a.phase === 'exit' && (dist < 28 || now - a.arrivedAt > a.holdMs + 900)) {
        a.el.style.opacity = '0';
        setTimeout(() => a.el.remove(), 220);
        agents.splice(i, 1);
        continue;
      }

      const tilt = Math.max(-14, Math.min(14, a.vx * 0.7));
      a.el.style.transform = `translate3d(${a.x.toFixed(1)}px, ${a.y.toFixed(1)}px, 0) rotate(${tilt.toFixed(1)}deg)`;
    }
    if (agents.length > 0) rafId = requestAnimationFrame(tick);
  }

  function findStickerEl(id) {
    return id && document.querySelector('.sticker[data-id="' + CSS.escape(id) + '"]:not([data-parked="1"])');
  }

  // Only animate the cursor. The real title and document always belong to the latest inventory.
  function revealLabel(agent, budgetMs) {
    const label = agent.el.querySelector('.nv-swarm-tag');
    const text = Array.from(label.textContent);
    if (text.length < 2 || motionPreference.matches) return;
    const caret = document.createElement('span');
    caret.className = 'nv-swarm-caret';
    const start = performance.now();
    function step(now) {
      if (!label.isConnected) return;
      const count = Math.max(1, Math.ceil(text.length * (now - start) / Math.min(360, budgetMs)));
      label.textContent = text.slice(0, count).join('');
      if (count < text.length) {
        label.appendChild(caret);
        requestAnimationFrame(step);
      }
    }
    requestAnimationFrame(step);
  }

  function setActiveOps(ops) {
    document.querySelectorAll('.sticker.ai-beam, .sticker.ai-liquid-fog').forEach((el) => {
      el.classList.remove('ai-beam', 'ai-liquid-fog');
    });
    if (!Array.isArray(ops) || ops.length === 0) return;
    for (const op of ops) {
      if (op.room !== undefined && (op.room ? 'dir:' + op.room : 'ws:' + projectRootPath) !== currentScopeId) continue;
      for (const id of op.stickerIds || []) {
        const el = findStickerEl(id);
        if (!el) continue;
        el.classList.add('ai-beam');
        if (op.tool === 'set_file_view') el.classList.add('ai-liquid-fog');
      }
    }
  }

  function playResult(res) {
    if (!res || typeof res !== 'object') return;
    if (res.project && res.project !== projectRootPath) return;
    if (res.room !== undefined && (res.room ? 'dir:' + res.room : 'ws:' + projectRootPath) !== currentScopeId) return;
    const budgetMs = Math.max(220, Math.min(720, Math.round((res.durationMs || 400) * 0.65)));

    // Committed edits point to actual visible stickers.
    if (Array.isArray(res.spatialDeltas)) {
      res.spatialDeltas.forEach((d, idx) => {
        if (!d.id || (d.cap && d.cap !== getActiveCapId())) return;
        const el = d.kind === 'masthead' || d.id === 'masthead'
          ? (document.getElementById('mh-title') || document.getElementById('skyline'))
          : findStickerEl(d.id);
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + Math.min(36, Math.max(18, rect.height * 0.35));
        setTimeout(() => {
          spawnAgent(cx, cy, d.title || d.kind || 'AI', Math.min(420, budgetMs), agent => {
            if (d.title) revealLabel(agent, budgetMs);
            if (d.kind === 'set_file_view') {
              el.classList.add('ai-crossfade');
              setTimeout(() => el.classList.remove('ai-crossfade'), 380);
            }
            if (el.classList.contains('sticker')) {
              el.classList.add('ai-beam');
              setTimeout(() => el.classList.remove('ai-beam'), Math.min(520, budgetMs + 140));
            }
          });
        }, idx * 55);
      });
    }
  }

  window.NovenSwarm = { setActiveOps, playResult };
})();
