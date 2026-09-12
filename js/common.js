/* =============================================================
 * 来一把 1game · 公共工具库 G
 * 五个小游戏共用：安全 DOM / 数学 / 指针拖拽 / 动画循环 /
 * 弹窗提示 / 统一结算渲染。任何元素缺失都不会让脚本崩掉。
 * ============================================================= */
(function (global) {
  'use strict';

  /* ---------------- 数学工具 ---------------- */
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
  const randFloat = (a, b) => Math.random() * (b - a) + a;
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const safeNum = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : (d || 0));

  /* ---------------- 安全 DOM ---------------- */
  const el = id => (typeof id === 'string' ? document.getElementById(id) : id) || null;
  const all = sel => Array.prototype.slice.call(document.querySelectorAll(sel));

  function walk(ids, fn) {
    (Array.isArray(ids) ? ids : [ids]).forEach(id => {
      const node = el(id);
      if (node) fn(node, id);
    });
  }
  const show = (...ids) => ids.forEach(i => walk(i, n => n.classList.remove('hidden')));
  const hide = (...ids) => ids.forEach(i => walk(i, n => n.classList.add('hidden')));
  const toggle = (id, force) => walk(id, n => n.classList.toggle('hidden', !!force));
  const setText = (id, v) => walk(id, n => { n.textContent = v == null ? '' : String(v); });
  const setHTML = (id, v) => walk(id, n => { n.innerHTML = v == null ? '' : String(v); });
  const css = (id, prop, val) => walk(id, n => { n.style[prop] = val; });
  const addClass = (id, c) => walk(id, n => n.classList.add(c));
  const removeClass = (id, c) => walk(id, n => n.classList.remove(c));

  function on(target, ev, fn, opt) {
    const node = typeof target === 'string' ? el(target) : target;
    if (!node || typeof fn !== 'function') return () => {};
    node.addEventListener(ev, fn, opt);
    return () => node.removeEventListener(ev, fn, opt);
  }

  /** 只在元素存在时取值，避免 `null.value` 崩溃 */
  function val(id, fallback) {
    const node = el(id);
    return node ? node.textContent : (fallback == null ? '' : fallback);
  }

  /* ---------------- Canvas 高清适配 ---------------- */
  const dpr = () => clamp(global.devicePixelRatio || 1, 1, 2.5);

  /** 把画布按 DPR 放大，返回已缩放的 ctx；绘制时请使用逻辑宽高 w/h */
  function prepCanvas(canvas, w, h) {
    if (!canvas || !canvas.getContext) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const ratio = dpr();
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    canvas.style.width = w + 'px';
    canvas.style.height = 'auto';
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return ctx;
  }

  /** 指针位置 → 画布逻辑坐标（兼容 CSS 缩放） */
  function localPoint(canvas, ev, logicalW) {
    const rect = canvas.getBoundingClientRect();
    const src = ev.touches && ev.touches[0] ? ev.touches[0] : ev;
    const scale = rect.width ? logicalW / rect.width : 1;
    return { x: (src.clientX - rect.left) * scale, y: (src.clientY - rect.top) * scale };
  }

  /* ---------------- 指针拖拽（自动清理，无监听泄漏） ---------------- */
  const HAS_POINTER = 'PointerEvent' in global;

  function drag(node, handlers) {
    if (!node) return () => {};
    const start = handlers && handlers.start;
    const move = handlers && handlers.move;
    const end = handlers && handlers.end;
    let active = false;
    let pid = null;

    function down(e) {
      if (e.button != null && e.button > 0) return;
      if (start && start(e) === false) return;
      active = true;
      pid = e.pointerId;
      if (node.setPointerCapture && pid != null) {
        try { node.setPointerCapture(pid); } catch (_) { /* 忽略 */ }
      }
      if (e.cancelable) e.preventDefault();
    }
    function moveH(e) {
      if (!active || (pid != null && e.pointerId !== pid)) return;
      if (e.cancelable) e.preventDefault();
      if (move) move(e);
    }
    function up(e) {
      if (!active) return;
      if (pid != null && e && e.pointerId != null && e.pointerId !== pid) return;
      active = false;
      if (node.releasePointerCapture && pid != null) {
        try { node.releasePointerCapture(pid); } catch (_) { /* 忽略 */ }
      }
      pid = null;
      if (end) end(e);
    }

    const offs = [];
    if (HAS_POINTER) {
      offs.push(on(node, 'pointerdown', down));
      offs.push(on(node, 'pointermove', moveH));
      offs.push(on(node, 'pointerup', up));
      offs.push(on(node, 'pointercancel', up));
      offs.push(on(node, 'lostpointercapture', up));
    } else {
      offs.push(on(node, 'mousedown', down), on(node, 'mousemove', moveH));
      offs.push(on(document, 'mouseup', up));
      offs.push(on(node, 'touchstart', e => { e.preventDefault(); down(e); }, { passive: false }));
      offs.push(on(node, 'touchmove', e => { e.preventDefault(); moveH(e); }, { passive: false }));
      offs.push(on(node, 'touchend', up), on(node, 'touchcancel', up));
    }
    return () => offs.forEach(fn => fn());
  }

  /* ---------------- 动画循环 ---------------- */
  const loops = [];

  /**
   * step(dt, now) 返回 true 即结束循环。
   * opts.pauseOnHidden：切到后台时自动停止并触发 onPause（相当于“松手”）。
   */
  function loop(step, opts) {
    const o = opts || {};
    let id = null;
    let last = 0;
    const api = {
      running: false,
      start() {
        if (api.running) return api;
        api.running = true;
        last = 0;
        if (loops.indexOf(api) < 0) loops.push(api);
        id = requestAnimationFrame(tick);
        return api;
      },
      stop() {
        if (!api.running) return api;
        api.running = false;
        const i = loops.indexOf(api);
        if (i >= 0) loops.splice(i, 1);
        if (id) cancelAnimationFrame(id);
        id = null;
        return api;
      },
      pause() {
        if (!api.running) return api;
        api.stop();
        if (typeof o.onPause === 'function') o.onPause();
        return api;
      },
    };
    function tick(now) {
      if (!api.running) return;
      if (!last) last = now;
      const dt = clamp((now - last) / 1000, 0, 0.05); // 掉帧/切后台不产生时间跳变
      last = now;
      let done = false;
      try { done = step(dt, now) === true; } catch (err) { console.error(err); done = true; }
      if (done) { api.stop(); return; }
      id = requestAnimationFrame(tick);
    }
    if (o.pauseOnHidden) api._pauseOnHidden = true;
    return api;
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    loops.slice().forEach(l => { if (l._pauseOnHidden) l.pause(); });
  });

  /* ---------------- 提示 / 弹窗 ---------------- */
  const tip = t => setText('flowTip', t);
  let lastFocus = null;

  function modal(title, bodyHtml) {
    const overlay = el('modalOverlay');
    const titleEl = el('modalTitle');
    const bodyEl = el('modalBody');
    if (!overlay || !titleEl || !bodyEl) { /* 页面缺少弹窗结构时优雅降级 */
      if (global.alert) global.alert(String(title));
      return;
    }
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml || '';
    lastFocus = document.activeElement;
    overlay.classList.remove('hidden');
    const btn = bodyEl.querySelector('button');
    if (btn) setTimeout(() => { try { btn.focus(); } catch (_) { /* 忽略 */ } }, 0);
  }
  function closeModal() {
    hide('modalOverlay');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (_) { /* 忽略 */ } }
    lastFocus = null;
  }

  function buzz(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch (_) { /* 忽略 */ }
  }

  /* ---------------- 评级 ---------------- */
  /** table: [[上限, 标签, 颜色类], ...] */
  function grade(table, value) {
    const v = safeNum(value, Infinity);
    for (let i = 0; i < table.length; i++) {
      if (v <= table[i][0]) return { label: table[i][1], colorClass: table[i][2] };
    }
    return { label: 'D', colorClass: 'text-gray' };
  }

  /* ---------------- 统一结算渲染 ---------------- */
  const WINNER_LINE = w =>
    w === 1 ? '<div class="round-winner text-green">👍 玩家1 此回合获胜！</div>'
      : w === 2 ? '<div class="round-winner text-green">👍 玩家2 此回合获胜！</div>'
        : '<div class="round-winner text-yellow">🤝 此回合平局！</div>';

  /**
   * o = { title, p1:{text, color}, p2:{text, color}, winner:0|1|2, s1, s2 }
   */
  function battleRound(o) {
    const opt = o || {};
    setHTML('resultContainer', `
      <div class="stats-group">
        <div class="stats-group-title">${opt.title || '⚔️ 本回合结果'}</div>
        <div class="versus-line">
          <span class="p1-color versus-name">玩家1</span>
          <span class="${(opt.p1 && opt.p1.color) || ''}">${(opt.p1 && opt.p1.text) || '-'}</span>
          <span class="versus-sep">|</span>
          <span class="p2-color versus-name">玩家2</span>
          <span class="${(opt.p2 && opt.p2.color) || ''}">${(opt.p2 && opt.p2.text) || '-'}</span>
        </div>
        ${WINNER_LINE(opt.winner | 0)}
        <div class="stats">
          <div class="stat-item"><div class="stat-label">玩家1 胜场</div><div class="stat-value p1-score">${safeNum(opt.s1)}</div></div>
          <div class="stat-item"><div class="stat-label">玩家2 胜场</div><div class="stat-value p2-score">${safeNum(opt.s2)}</div></div>
        </div>
      </div>`);
    show('resultContainer');
  }

  /** 单人结果：valueText 你的值，diffText 误差，g 评级对象 */
  function soloFeedback(valueText, diffText, g) {
    setHTML('feedbackText',
      `你的结果：<span class="text-green">${valueText}</span> · 误差：<span class="${g.colorClass}">${diffText}</span> · <span class="${g.colorClass}">${g.label}</span>`);
  }

  /** 赛末弹窗：backCall 为 onclick 字符串 */
  function finalModal(s1, s2, backCall) {
    const a = safeNum(s1), b = safeNum(s2);
    const title = a > b ? '🎉 玩家1 赢了！' : b > a ? '🎉 玩家2 赢了！' : '🤝 平局';
    const desc = a > b ? '玩家1 获得了胜利！' : b > a ? '玩家2 获得了胜利！' : '实力相当！势均力敌！';
    modal(title, `
      <div>最终比分</div>
      <div class="final-score">
        <span class="highlight p1-color">玩家1 ${a}</span>
        <span class="final-sep">:</span>
        <span class="highlight p2-color">${b} 玩家2</span>
      </div>
      <div>${desc}</div>
      <div class="modal-actions"><button class="btn btn-primary" onclick="${backCall}">再来一局</button></div>`);
  }

  /** 绑定 BO 赛制按钮 */
  function bindBo(onPick) {
    all('.bo-btn').forEach(btn => {
      on(btn, 'click', () => {
        all('.bo-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const bo = parseInt(btn.dataset.bo, 10);
        setTimeout(() => onPick(safeNum(bo, -1)), 180);
      });
    });
  }

  /** 单人 / 双人 结果区通用清理 */
  function clearResult() {
    hide('resultContainer');
    setHTML('resultContainer', '');
    setText('feedbackText', '');
  }

  /** 回合信息文案 */
  function roundText(round, bo) {
    return bo > 0 ? `第 ${round} / ${bo} 回合` : `第 ${round} 回合（无限模式）`;
  }

  function setScores(a, b) {
    setText('p1Score', a);
    setText('p2Score', b);
  }

  /* ---------------- 页面启动 ---------------- */
  function boot() {
    on(document, 'keydown', e => {
      if (e.key === 'Escape') closeModal();
    });
    on('modalOverlay', 'click', e => {
      if (e.target === el('modalOverlay')) closeModal();
    });
    // 点击按钮后主动失焦，避免空格/回车误触发上一个按钮
    on(document, 'click', e => {
      const t = e.target;
      const btn = t && t.closest ? t.closest('button, .nav-card') : null;
      if (btn) setTimeout(() => { try { btn.blur(); } catch (_) { /* 忽略 */ } }, 0);
    });
    global.addEventListener('error', e => console.warn('[1game]', e && e.message));
    document.documentElement.classList.add('js-ready');
  }

  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', boot);
  else boot();

  global.G = {
    clamp, randInt, randFloat, lerp, easeOutCubic, safeNum,
    el, all, show, hide, toggle, setText, setHTML, css, addClass, removeClass, on, val,
    prepCanvas, localPoint, dpr,
    drag, loop,
    tip, modal, closeModal, buzz,
    grade, battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
  };
})(window);
