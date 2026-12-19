/* =============================================================
 * 🌈 色一把（V2）—— 用取色器调出目标颜色
 * V2 升级：评分改用 CIEDE2000 色差（更贴近人眼感知），
 *           目标色在 HSV 空间内采样并避开初始色、差值可分解为
 *           明度 / 彩度 / 色相三项、双向 Battle 也展示色块对比、
 *           色相条与色板支持键盘微调
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, setHTML, css, clamp, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    drag, grade, buzz, replayClass, createTracker, sfx,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  // 基于 CIEDE2000 色差的评级（1.0 ≈ 人眼刚可分辨的差异）
  const GRADE = [
    [1.5, 'S+', 'text-skyblue'],
    [3, 'S', 'text-orange'],
    [6, 'A', 'text-purple'],
    [10, 'B', 'text-blue'],
    [15, 'C', 'text-red'],
  ];

  const tracker = createTracker('color', { format: v => Number(v).toFixed(1) });

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetR: 0, targetG: 0, targetB: 0,
    p1H: 0, p1S: 50, p1V: 80,
    p2H: 0, p2S: 50, p2V: 80,
    p1Score: 0, p2Score: 0,
    roundActive: false,
    log: [],
  };

  /* ---------------- 色彩工具 ---------------- */
  function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 100) / 100;
    v = clamp(v, 0, 100) / 100;
    const c = v * s;
    const hh = h / 60;
    const x = c * (1 - Math.abs((hh % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (hh < 1) { r = c; g = x; }
    else if (hh < 2) { r = x; g = c; }
    else if (hh < 3) { g = c; b = x; }
    else if (hh < 4) { g = x; b = c; }
    else if (hh < 5) { r = x; b = c; }
    else { r = c; b = x; }
    const m = v - c;
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b]
      .map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('').toUpperCase();
  }

  /** sRGB → CIE Lab（D65） */
  function rgbToLab(r, g, b) {
    const toLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const rn = toLin(r / 255), gn = toLin(g / 255), bn = toLin(b / 255);
    const X = (rn * 0.4124 + gn * 0.3576 + bn * 0.1805) / 0.95047;
    const Y = (rn * 0.2126 + gn * 0.7152 + bn * 0.0722);
    const Z = (rn * 0.0193 + gn * 0.1192 + bn * 0.9505) / 1.08883;
    const f = t => (t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116);
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  }

  /**
   * CIEDE2000 色差（Sharma 实现口径）
   * 返回 { dE, dL, dC, dH }：dE 为总色差；dL / dC / dH 为加权后的
   * 明度差、彩度差、色相差分量（带符号，第二个颜色相对第一个）。
   */
  function ciede2000(lab1, lab2) {
    const L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
    const L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
    const RAD = Math.PI / 180;
    const pow7 = x => Math.pow(x, 7);

    const C1 = Math.hypot(a1, b1);
    const C2 = Math.hypot(a2, b2);
    const Cbar = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(pow7(Cbar) / (pow7(Cbar) + pow7(25))));
    const a1p = (1 + G) * a1;
    const a2p = (1 + G) * a2;
    const C1p = Math.hypot(a1p, b1);
    const C2p = Math.hypot(a2p, b2);

    const hueOf = (ap, bp) => {
      if (Math.abs(ap) < 1e-12 && Math.abs(bp) < 1e-12) return 0;
      const h = Math.atan2(bp, ap) / RAD;
      return h < 0 ? h + 360 : h;
    };
    const h1p = hueOf(a1p, b1);
    const h2p = hueOf(a2p, b2);

    const dLp = L2 - L1;
    const dCp = C2p - C1p;
    let dhp = 0;
    if (C1p * C2p !== 0) {
      dhp = h2p - h1p;
      if (dhp > 180) dhp -= 360;
      else if (dhp < -180) dhp += 360;
    }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * RAD);

    const Lbp = (L1 + L2) / 2;
    const Cbp = (C1p + C2p) / 2;
    let hbp;
    if (C1p * C2p === 0) {
      hbp = h1p + h2p;
    } else if (Math.abs(h1p - h2p) <= 180) {
      hbp = (h1p + h2p) / 2;
    } else if (h1p + h2p < 360) {
      hbp = (h1p + h2p + 360) / 2;
    } else {
      hbp = (h1p + h2p - 360) / 2;
    }

    const T = 1
      - 0.17 * Math.cos((hbp - 30) * RAD)
      + 0.24 * Math.cos((2 * hbp) * RAD)
      + 0.32 * Math.cos((3 * hbp + 6) * RAD)
      - 0.20 * Math.cos((4 * hbp - 63) * RAD);
    const dTheta = 30 * Math.exp(-Math.pow((hbp - 275) / 25, 2));
    const Rc = 2 * Math.sqrt(pow7(Cbp) / (pow7(Cbp) + pow7(25)));
    const Sl = 1 + (0.015 * Math.pow(Lbp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbp - 50, 2));
    const Sc = 1 + 0.045 * Cbp;
    const Sh = 1 + 0.015 * Cbp * T;
    const Rt = -Math.sin(2 * dTheta * RAD) * Rc;

    const tL = dLp / Sl;
    const tC = dCp / Sc;
    const tH = dHp / Sh;
    const dE = Math.sqrt(tL * tL + tC * tC + tH * tH + Rt * tC * tH);
    return { dE, dL: tL, dC: tC, dH: tH };
  }

  /** 计算两个 RGB 的 CIEDE2000（目标色 → 玩家色） */
  function deltaE(targetRgb, playerRgb) {
    return ciede2000(
      rgbToLab(targetRgb[0], targetRgb[1], targetRgb[2]),
      rgbToLab(playerRgb[0], playerRgb[1], playerRgb[2])
    );
  }

  function breakdownHtml(res) {
    const sign = v => (v >= 0 ? '+' : '') + v.toFixed(1);
    const cls = v => (Math.abs(v) < 0.05 ? '' : v > 0 ? ' up' : ' down');
    return `<div class="de-breakdown">`
      + `<span>明度<b class="${cls(res.dL)}">${sign(res.dL)}</b></span>`
      + `<span>彩度<b class="${cls(res.dC)}">${sign(res.dC)}</b></span>`
      + `<span>色相<b>${Math.abs(res.dH).toFixed(1)}</b></span>`
      + `</div>`;
  }

  /* ---------------- 界面切换 ---------------- */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToModeSelect() {
    closeModal();
    show('modeSelect', 'ruleTip');
    hide('boSelect', 'gameContainer');
    resetGame();
  }

  function startSolo() {
    state.mode = 'solo';
    state.bo = 1;
    state.maxRounds = 999;
    showGame();
    initUI(1);
    tip('点击「开始」生成目标颜色');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI(2);
    tip('双人 Battle 已就绪！点击「开始」生成目标颜色');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetSwatch', 'playersArea', 'compareArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setHTML('compareArea', '');
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.roundActive = false;
    state.log = [];
    tracker.reset();
    setScores(0, 0);
    buildPlayers(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.roundActive = false;
    state.log = [];
    setScores(0, 0);
  }

  /* ---------------- 玩家状态读写 ---------------- */
  const getH = p => (p === 1 ? state.p1H : state.p2H);
  const getS = p => (p === 1 ? state.p1S : state.p2S);
  const getV = p => (p === 1 ? state.p1V : state.p2V);
  function setHSV(p, h, s, v) {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 100);
    v = clamp(v, 0, 100);
    if (p === 1) { state.p1H = h; state.p1S = s; state.p1V = v; }
    else { state.p2H = h; state.p2S = s; state.p2V = v; }
  }
  const playerRgb = p => hsvToRgb(getH(p), getS(p), getV(p));

  function randomStart(p) {
    setHSV(p, Math.random() * 360, 25 + Math.random() * 57, 55 + Math.random() * 40);
  }

  /**
   * 目标色：在 HSV 空间采样（避免过灰、过暗的难色），
   * 并尽量远离两位玩家的初始色，避免「开局就蒙对」
   */
  function pickTarget() {
    const starts = [playerRgb(1), playerRgb(2)];
    let best = null;
    let bestMin = -1;
    for (let i = 0; i < 16; i++) {
      const rgb = hsvToRgb(Math.random() * 360, 30 + Math.random() * 65, 40 + Math.random() * 60);
      let minD = Infinity;
      starts.forEach(s => {
        const d = deltaE(rgb, s).dE;
        if (d < minD) minD = d;
      });
      if (minD > bestMin) { bestMin = minD; best = rgb; }
      if (minD >= 12) break;
    }
    return best || hsvToRgb(Math.random() * 360, 70, 85);
  }

  function buildPlayers(count) {
    const area = el('playersArea');
    if (!area) return;
    area.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const cls = p === 1 ? 'p1' : 'p2';
      const wrap = document.createElement('div');
      wrap.className = 'player-panel';
      wrap.innerHTML = `
        <div class="player-name ${cls}">${count === 1 ? '🌈 你的调色盘' : `玩家 ${p}`}</div>
        <div class="color-preview" id="preview_p${p}"></div>
        <div class="picker-wrap">
          <div class="hue-bar" id="hueBar_p${p}" tabindex="0" role="slider"
               aria-label="色相（左右方向键微调）" aria-valuemin="0" aria-valuemax="359">
            <div class="hue-thumb" id="hueThumb_p${p}"></div>
          </div>
          <div class="sv-canvas" id="svCanvas_p${p}" tabindex="0"
               aria-label="饱和度与明度（方向键微调）">
            <div class="sv-overlay-white"></div>
            <div class="sv-overlay-black"></div>
            <div class="sv-thumb" id="svThumb_p${p}"></div>
          </div>
          <div class="hue-label" id="hueLabel_p${p}">H:0° S:50% V:80%</div>
        </div>`;
      area.appendChild(wrap);
      bindPicker(p);
      updatePreview(p);
    }
  }

  function updatePreview(p) {
    const [r, g, b] = playerRgb(p);
    const hex = rgbToHex(r, g, b);
    css(`preview_p${p}`, 'backgroundColor', hex);
    setText(`hueLabel_p${p}`, `H:${Math.round(getH(p))}° S:${Math.round(getS(p))}% V:${Math.round(getV(p))}%`);

    const bar = el(`hueBar_p${p}`);
    if (bar) {
      const w = bar.getBoundingClientRect().width || 1;
      css(`hueThumb_p${p}`, 'left', (clamp(getH(p), 0, 360) / 360 * w) + 'px');
      css(`hueThumb_p${p}`, 'backgroundColor', rgbToHex(...hsvToRgb(getH(p), 96, 100)));
      bar.setAttribute('aria-valuenow', Math.round(getH(p)));
    }

    const sv = el(`svCanvas_p${p}`);
    if (sv) {
      const rect = sv.getBoundingClientRect();
      const w = rect.width || 1;
      const h = rect.height || 1;
      css(`svThumb_p${p}`, 'left', (clamp(getS(p), 0, 100) / 100 * w) + 'px');
      css(`svThumb_p${p}`, 'top', ((100 - clamp(getV(p), 0, 100)) / 100 * h) + 'px');
      css(`svCanvas_p${p}`, 'backgroundColor', rgbToHex(...hsvToRgb(getH(p), 100, 100)));
      sv.setAttribute('aria-valuetext', `饱和度 ${Math.round(getS(p))}%，明度 ${Math.round(getV(p))}%`);
    }
  }

  function bindPicker(p) {
    const hueBar = el(`hueBar_p${p}`);
    const svBox = el(`svCanvas_p${p}`);
    if (!hueBar || !svBox) return;

    const pickHue = e => {
      const rect = hueBar.getBoundingClientRect();
      const w = rect.width || 1;
      const ratio = clamp((e.clientX - rect.left) / w, 0, 1);
      setHSV(p, ratio * 360, getS(p), getV(p));
      updatePreview(p);
    };
    const pickSV = e => {
      const rect = svBox.getBoundingClientRect();
      const w = rect.width || 1;
      const h = rect.height || 1;
      const s = clamp((e.clientX - rect.left) / w, 0, 1) * 100;
      const v = clamp(1 - (e.clientY - rect.top) / h, 0, 1) * 100;
      setHSV(p, getH(p), s, v);
      updatePreview(p);
    };

    // 指针捕获：拖动时不会因移出元素而“断线”，也不会重复绑定 document 监听
    drag(hueBar, {
      start: e => {
        if (!state.roundActive) return false;
        pickHue(e);
        sfx.tick();
        return true;
      },
      move: pickHue,
    });
    drag(svBox, {
      start: e => {
        if (!state.roundActive) return false;
        pickSV(e);
        sfx.tick();
        return true;
      },
      move: pickSV,
    });

    // 键盘微调：色相条 ← → ±1°（Shift ±5°）
    on(hueBar, 'keydown', e => {
      if (!state.roundActive) return;
      const step = e.shiftKey ? 5 : 1;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setHSV(p, getH(p) + (e.key === 'ArrowRight' ? step : -step), getS(p), getV(p));
        updatePreview(p);
        sfx.tick();
      }
    });
    // 色板：← → 调饱和度，↑ ↓ 调明度
    on(svBox, 'keydown', e => {
      if (!state.roundActive) return;
      const step = e.shiftKey ? 5 : 1;
      let s = getS(p), v = getV(p);
      if (e.key === 'ArrowLeft') s -= step;
      else if (e.key === 'ArrowRight') s += step;
      else if (e.key === 'ArrowUp') v += step;
      else if (e.key === 'ArrowDown') v -= step;
      else return;
      e.preventDefault();
      setHSV(p, getH(p), s, v);
      updatePreview(p);
      sfx.tick();
    });
  }

  function renderCompare(items) {
    setHTML('compareArea', items.map((it, i) =>
      `<div class="compare-item">
        <div class="compare-label">${it.label}</div>
        <div class="compare-swatch" id="cmpSw_${i}"></div>
        ${it.sub ? `<div class="compare-sub">${it.sub}</div>` : ''}
      </div>`).join(''));
    items.forEach((it, i) => css('cmpSw_' + i, 'backgroundColor', it.hex));
    show('compareArea');
  }

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    randomStart(1);
    randomStart(2);
    const t = pickTarget();
    state.targetR = t[0];
    state.targetG = t[1];
    state.targetB = t[2];
    state.roundActive = true;

    show('targetLabel', 'targetSwatch', 'playersArea');
    css('targetSwatch', 'backgroundColor', rgbToHex(state.targetR, state.targetG, state.targetB));
    replayClass('targetSwatch', 'pop');
    hide('compareArea');
    setHTML('compareArea', '');
    clearResult();

    updatePreview(1);
    if (state.mode === 'battle') updatePreview(2);

    hide('btnStart', 'btnNext');
    show('btnConfirm');

    if (state.mode === 'solo') {
      tip('🌈 目标颜色已生成！拖动色相条与色板调配，接近后点「确定」');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('🌈 目标颜色已生成！两名玩家分别调配，准备好后点「确定」');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
    sfx.press();
  }

  function confirmColor() {
    if (!state.roundActive) return;
    state.roundActive = false;
    buzz();
    sfx.lock();

    const rgb1 = playerRgb(1);
    const res1 = deltaE([state.targetR, state.targetG, state.targetB], rgb1);
    if (state.mode === 'solo') {
      handleSoloResult(res1, rgb1);
    } else {
      const rgb2 = playerRgb(2);
      const res2 = deltaE([state.targetR, state.targetG, state.targetB], rgb2);
      handleBattleResult(res1, res2, rgb1, rgb2);
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(res, rgb) {
    const de = res.dE;
    const g0 = grade(GRADE, de);
    tracker.push(de, de <= 3);
    renderCompare([
      { label: '目标', hex: rgbToHex(state.targetR, state.targetG, state.targetB), sub: '' },
      { label: '你的', hex: rgbToHex(rgb[0], rgb[1], rgb[2]), sub: 'ΔE ' + de.toFixed(1) },
    ]);
    soloFeedback('ΔE ' + de.toFixed(1), de.toFixed(1), g0, breakdownHtml(res) + tracker.summary());
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
    sfx.grade(g0.label);
  }

  function handleBattleResult(res1, res2, rgb1, rgb2) {
    const d1 = res1.dE, d2 = res2.dE;
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    renderCompare([
      { label: '目标', hex: rgbToHex(state.targetR, state.targetG, state.targetB), sub: '' },
      { label: '玩家1', hex: rgbToHex(rgb1[0], rgb1[1], rgb1[2]), sub: 'ΔE ' + d1.toFixed(1) },
      { label: '玩家2', hex: rgbToHex(rgb2[0], rgb2[1], rgb2[2]), sub: 'ΔE ' + d2.toFixed(1) },
    ]);

    battleRound({
      p1: { text: `ΔE ${d1.toFixed(1)}`, color: diffClass(d1) },
      p2: { text: `ΔE ${d2.toFixed(1)}`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: `🎯 目标色 ${rgbToHex(state.targetR, state.targetG, state.targetB)} · 按 CIEDE2000 色差评分`,
    });

    hide('btnConfirm');
    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showBattleFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点击「下一回合」继续比赛！');
    if (winner) sfx.win(); else sfx.tap();
  }

  function diffClass(d) { return d <= 3 ? 'text-green' : d <= 10 ? 'text-yellow' : 'text-red'; }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect()', state.log);
    hide('btnNext');
    show('btnStart');
  }

  // 窗口尺寸变化时校正滑块位置
  window.addEventListener('resize', () => {
    updatePreview(1);
    if (state.mode === 'battle') updatePreview(2);
  });

  /* ---------------- 对外暴露 ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.confirmColor = confirmColor;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
