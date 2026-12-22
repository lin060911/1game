/* =============================================================
 * 来一把 1game · 公共核心（core）
 * 数学工具 / 洗牌袋 / 安全 DOM / 本地存储
 * 任何元素缺失都不会让脚本崩掉。
 * ============================================================= */
(function (global) {
  'use strict';
  const G = global.G = global.G || {};

  /* ---------------- 数学工具 ---------------- */
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
  const randFloat = (a, b) => Math.random() * (b - a) + a;
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const easeInCubic = t => t * t * t;
  const easeOutQuad = t => 1 - (1 - t) * (1 - t);
  const safeNum = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : (d || 0));

  /**
   * 洗牌袋：把 [a, b] 内所有整数打乱后逐个取出，取完再洗。
   * 既保证长期分布均匀，又避免连续两回合抽到同一个数。
   */
  function bagInt(a, b) {
    let pool = [];
    let last = null;
    return function next() {
      if (!pool.length) {
        pool = [];
        for (let i = a; i <= b; i++) pool.push(i);
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
        }
        // 避免新一轮的第一个数与上一轮最后一个数相同
        if (pool.length > 1 && pool[pool.length - 1] === last) {
          const tmp = pool[pool.length - 1];
          pool[pool.length - 1] = pool[0];
          pool[0] = tmp;
        }
      }
      last = pool.pop();
      return last;
    };
  }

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

  /** 重新触发一次 CSS 动画（先移除类、强制回流、再加回） */
  function replayClass(id, c) {
    walk(id, n => {
      n.classList.remove(c);
      void n.offsetWidth;
      n.classList.add(c);
    });
  }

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

  /* ---------------- 本地存储（隐私模式下降级为内存） ---------------- */
  const store = {
    prefix: '1game.v2.',
    get(key, def) {
      try {
        const raw = global.localStorage.getItem(store.prefix + key);
        return raw == null ? def : JSON.parse(raw);
      } catch (_) { return def; }
    },
    set(key, val) {
      try {
        global.localStorage.setItem(store.prefix + key, JSON.stringify(val));
        return true;
      } catch (_) { return false; }
    },
    remove(key) {
      try { global.localStorage.removeItem(store.prefix + key); } catch (_) { /* 忽略 */ }
    },
  };

  Object.assign(G, {
    clamp, randInt, randFloat, lerp, easeOutCubic, easeInCubic, easeOutQuad, safeNum, bagInt,
    el, all, show, hide, toggle, setText, setHTML, css, addClass, removeClass, on, val, replayClass,
    store,
  });
})(window);
