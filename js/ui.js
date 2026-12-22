/* =============================================================
 * 来一把 1game · 界面反馈（ui）
 * 成绩追踪 / 提示 / 弹窗 / 评级 / 统一结算
 * 依赖 core：el / all / show / hide / setText / setHTML / on / safeNum / store
 * ============================================================= */
(function (global) {
  'use strict';
  const G = global.G;
  const { el, all, show, hide, setText, setHTML, on, safeNum, store } = G;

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

  Object.assign(G, {
    createTracker, tip, modal, closeModal, buzz, grade,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
  });
})(window);
