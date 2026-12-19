/* =============================================================
 * 来一把 1game · 公共工具库 G（V2）
 * 五个小游戏共用：安全 DOM / 数学 / 指针拖拽 / 动画循环 /
 * 弹窗提示 / 统一结算 / 本地存储 / WebAudio 音效 / 成绩追踪
 * 任何元素缺失都不会让脚本崩掉。
 * ============================================================= */
(function (global) {
  'use strict';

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

  /* ---------------- WebAudio 轻量音效（纯合成，无素材） ---------------- */
  const sfx = (function () {
    let ctx = null;
    let muted = store.get('muted', false) === true;
    let pour = null;
    let btn = null;

    function audio() {
      if (muted) return null;
      if (!ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        try { ctx = new AC(); } catch (_) { return null; }
      }
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (_) { /* 忽略 */ } }
      return ctx;
    }

    /** 单音：freq → to（可选滑音），指数衰减包络 */
    function tone(freq, dur, opt) {
      const o = opt || {};
      const c = audio();
      if (!c) return;
      try {
        const t0 = c.currentTime + (o.delay || 0);
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + dur);
        const peak = Math.max(0.0002, o.gain == null ? 0.05 : o.gain);
        const atk = Math.min(o.attack == null ? 0.01 : o.attack, dur * 0.5);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(c.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      } catch (_) { /* 忽略音频异常 */ }
    }

    function renderBtn() {
      if (!btn) return;
      btn.textContent = muted ? '🔇' : '🔊';
      btn.title = muted ? '音效已关闭（M）' : '音效已开启（M）';
      btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
      btn.classList.toggle('is-muted', muted);
    }

    const api = {
      get muted() { return muted; },
      get supported() { return !!(global.AudioContext || global.webkitAudioContext); },
      /** 在首次用户手势里调用，解锁浏览器音频策略 */
      unlock() { audio(); },

      tone,

      /** 轻点 */
      tap() { tone(520, 0.055, { type: 'triangle', gain: 0.04, to: 620 }); },
      /** 开始 / 按键确认 */
      press() { tone(720, 0.075, { type: 'sine', gain: 0.055, to: 920 }); },
      /** 锁定 / 掐表 */
      lock() {
        tone(440, 0.08, { type: 'sine', gain: 0.06 });
        tone(660, 0.13, { type: 'sine', gain: 0.045, delay: 0.055 });
      },
      /** 倒计时式节拍 */
      tick() { tone(980, 0.03, { type: 'square', gain: 0.018 }); },
      /** 胜利琶音 */
      win() {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          tone(f, 0.24, { type: 'triangle', gain: 0.055, delay: i * 0.085 }));
      },
      /** 失败提示 */
      miss() { tone(220, 0.2, { type: 'sawtooth', gain: 0.028, to: 140 }); },

      /** 按评级播放结算音 */
      grade(label) {
        const seq = {
          'S+': [880, 1108.73, 1318.51, 1760],
          'S': [659.25, 783.99, 1046.5],
          'A': [523.25, 659.25, 783.99],
          'B': [440, 587.33],
          'C': [349.23, 392],
          'D': [196, 155.56],
        }[label];
        if (!seq) return;
        const slow = label === 'S+' || label === 'S';
        const low = label === 'D';
        seq.forEach((f, i) => tone(f, slow ? 0.24 : 0.15, {
          type: low ? 'sawtooth' : 'triangle',
          gain: low ? 0.026 : 0.05,
          delay: i * (slow ? 0.085 : 0.06),
        }));
      },

      /* 倒水声：带通白噪声 + 随水位升高的中心频率 */
      pourStart() {
        const c = audio();
        if (!c || pour) return;
        try {
          const len = Math.floor(c.sampleRate * 1.2);
          const buf = c.createBuffer(1, len, c.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
          const src = c.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const flt = c.createBiquadFilter();
          flt.type = 'bandpass';
          flt.frequency.value = 820;
          flt.Q.value = 0.85;
          const g = c.createGain();
          g.gain.setValueAtTime(0.0001, c.currentTime);
          g.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 0.09);
          src.connect(flt);
          flt.connect(g);
          g.connect(c.destination);
          src.start();
          pour = { src, flt, g };
        } catch (_) { pour = null; }
      },
      pourLevel(v) {
        if (!pour || !ctx) return;
        try {
          pour.flt.frequency.setTargetAtTime(760 + clamp(v, 0, 100) * 9, ctx.currentTime, 0.06);
        } catch (_) { /* 忽略 */ }
      },
      pourStop() {
        if (!pour || !ctx) { pour = null; return; }
        const p = pour;
        pour = null;
        try {
          p.g.gain.cancelScheduledValues(ctx.currentTime);
          p.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.045);
          p.src.stop(ctx.currentTime + 0.35);
        } catch (_) { /* 忽略 */ }
      },

      toggle() {
        muted = !muted;
        if (muted) api.pourStop();
        store.set('muted', muted);
        renderBtn();
        return muted;
      },

      /** 在页面角落挂一个音效开关 */
      mountToggle() {
        if (el('soundToggle') || !document.body) return;
        btn = document.createElement('button');
        btn.id = 'soundToggle';
        btn.type = 'button';
        btn.className = 'sound-toggle';
        btn.setAttribute('aria-label', '开关音效');
        document.body.appendChild(btn);
        on(btn, 'click', () => {
          const m = api.toggle();
          if (!m) api.tap();
        });
        renderBtn();
      },
    };
    return api;
  })();

  /* ---------------- 成绩追踪（单人模式：纪录 / 连击 / 均值） ---------------- */
  /**
   * createTracker(key, { lowerIsBetter = true, format = v => String(v) })
   * 返回 tracker：reset() / push(value, elite) / summary() / best / avg / streak
   */
  function createTracker(key, opts) {
    const o = opts || {};
    const lower = o.lowerIsBetter !== false;
    const fmt = o.format || (v => String(v));
    const bestKey = 'best.' + key;
    const rawSaved = store.get(bestKey, null);
    const saved = (rawSaved !== null && rawSaved !== '' && Number.isFinite(Number(rawSaved))) ? Number(rawSaved) : null;
    const hadSaved = saved !== null;

    const t = {
      key,
      count: 0,
      sum: 0,
      last: null,
      best: saved,
      newRecord: false,
      streak: 0,
      maxStreak: 0,
      format: fmt,
      reset() {
        t.count = 0; t.sum = 0; t.last = null; t.newRecord = false; t.streak = 0; t.maxStreak = 0;
      },
      push(value, elite) {
        const v = safeNum(value, 0);
        t.count++;
        t.sum += v;
        t.last = v;
        t.newRecord = false;
        const improved = t.best === null || (lower ? v < t.best : v > t.best);
        if (improved) {
          t.newRecord = !!(hadSaved || t.count > 1);
          t.best = v;
          store.set(bestKey, v);
        }
        if (elite) {
          t.streak++;
          if (t.streak > t.maxStreak) t.maxStreak = t.streak;
        } else {
          t.streak = 0;
        }
        return t;
      },
      get avg() { return t.count ? t.sum / t.count : 0; },
      summary() {
        const chips = [];
        if (t.newRecord) chips.push('<span class="meta-chip is-record">🏆 新纪录！</span>');
        if (t.streak >= 2) chips.push(`<span class="meta-chip is-streak">🔥 精英连击 ×${t.streak}</span>`);
        if (t.best !== null && (t.count > 1 || hadSaved)) chips.push(`<span class="meta-chip">最佳 ${fmt(t.best)}</span>`);
        if (t.count > 1) chips.push(`<span class="meta-chip">本局均值 ${fmt(t.avg)}</span>`);
        return chips.length ? `<div class="meta-row">${chips.join('')}</div>` : '';
      },
    };
    return t;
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
    // 内容自带了操作按钮（如「再来一局」）时，隐藏弹窗自带的「了解」按钮
    overlay.classList.toggle('has-actions', !!bodyEl.querySelector('.modal-actions'));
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
   * o = { title, p1:{text, color}, p2:{text, color}, winner:0|1|2, s1, s2, note }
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
        ${opt.note ? `<div class="round-note">${opt.note}</div>` : ''}
        <div class="stats">
          <div class="stat-item"><div class="stat-label">玩家1 胜场</div><div class="stat-value p1-score">${safeNum(opt.s1)}</div></div>
          <div class="stat-item"><div class="stat-label">玩家2 胜场</div><div class="stat-value p2-score">${safeNum(opt.s2)}</div></div>
        </div>
      </div>`);
    show('resultContainer');
  }

  /**
   * 单人结果：valueText 你的值，diffText 误差，g 评级对象
   * extraHtml：附加信息（差值分解、成绩追踪 chips 等）
   */
  function soloFeedback(valueText, diffText, g, extraHtml) {
    setHTML('feedbackText',
      `你的结果：<span class="text-green">${valueText}</span> · 误差：<span class="${g.colorClass}">${diffText}</span> · <span class="${g.colorClass}">${g.label}</span>`
      + (extraHtml ? `<div class="feedback-extra">${extraHtml}</div>` : ''));
  }

  function longestRun(log, who) {
    let best = 0, cur = 0;
    (log || []).forEach(w => {
      if (w === who) { cur++; if (cur > best) best = cur; } else cur = 0;
    });
    return best;
  }

  /** 赛末弹窗：backCall 为 onclick 字符串；log 为每回合胜者数组（1 / 2 / 0） */
  function finalModal(s1, s2, backCall, log) {
    const a = safeNum(s1), b = safeNum(s2);
    const title = a > b ? '🎉 玩家1 赢了！' : b > a ? '🎉 玩家2 赢了！' : '🤝 平局';
    const desc = a > b ? '玩家1 获得了胜利！' : b > a ? '玩家2 获得了胜利！' : '实力相当！势均力敌！';

    let logHtml = '';
    if (Array.isArray(log) && log.length) {
      const dots = log.map((w, i) => {
        const cls = w === 1 ? 'is-p1' : w === 2 ? 'is-p2' : 'is-draw';
        return `<span class="log-dot ${cls}" title="第 ${i + 1} 回合">${w === 1 ? '1' : w === 2 ? '2' : '·'}</span>`;
      }).join('');
      const r1 = longestRun(log, 1), r2 = longestRun(log, 2);
      const note = (r1 >= 2 || r2 >= 2)
        ? `<div class="log-note">最长连胜 · 玩家1 ${r1} 回合 / 玩家2 ${r2} 回合</div>` : '';
      logHtml = `<div class="log-strip"><div class="log-title">回合走势</div><div class="log-dots">${dots}</div>${note}</div>`;
    }

    modal(title, `
      <div>最终比分</div>
      <div class="final-score">
        <span class="highlight p1-color">玩家1 ${a}</span>
        <span class="final-sep">:</span>
        <span class="highlight p2-color">${b} 玩家2</span>
      </div>
      <div>${desc}</div>
      ${logHtml}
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
      // 全局静音键 M
      if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const m = sfx.toggle();
        if (!m) sfx.tap();
      }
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

    sfx.mountToggle();
    // 首次手势解锁音频
    const unlock = () => {
      sfx.unlock();
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
    };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);

    document.documentElement.classList.add('js-ready');
  }

  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', boot);
  else boot();

  // 各游戏页面里的内联 onclick（如赛末弹窗的「再来一局」）都会调用 closeModal，
  // 由公共库统一挂到 window，避免某个页面漏写时按钮点了没反应
  global.closeModal = closeModal;

  global.G = {
    clamp, randInt, randFloat, lerp, easeOutCubic, easeInCubic, easeOutQuad, safeNum, bagInt,
    el, all, show, hide, toggle, setText, setHTML, css, addClass, removeClass, on, val, replayClass,
    store, sfx, createTracker,
    prepCanvas, localPoint, dpr,
    drag, loop,
    tip, modal, closeModal, buzz,
    grade, battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
  };
})(window);
