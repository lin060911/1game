/* =============================================================
 * 来一把 1game · 输入与动画（input）
 * Canvas 高清适配 / 指针拖拽 / 可控动画循环
 * 依赖 core：clamp / on
 * ============================================================= */
(function (global) {
  'use strict';
  const G = global.G;
  const { clamp, on } = G;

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

  Object.assign(G, { prepCanvas, localPoint, dpr, drag, loop });
})(window);
