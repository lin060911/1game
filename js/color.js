/* =============================================================
 * 🌈 色一把 —— 用取色器调出目标颜色
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, setHTML, css, randInt, clamp, tip, closeModal,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    drag, grade, buzz,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  const GRADE = [
    [3, 'S+', 'text-skyblue'],
    [7.5, 'S', 'text-orange'],
    [12.5, 'A', 'text-purple'],
    [17.5, 'B', 'text-blue'],
    [20, 'C', 'text-red'],
  ];

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetR: 0, targetG: 0, targetB: 0,
    p1H: 0, p1S: 50, p1V: 80,
    p2H: 0, p2S: 50, p2V: 80,
    p1Score: 0, p2Score: 0,
    p1History: [],
    roundActive: false,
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

  function rgbToLab(r, g, b) {
    const toLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const rn = toLin(r / 255), gn = toLin(g / 255), bn = toLin(b / 255);
    let X = (rn * 0.4124 + gn * 0.3576 + bn * 0.1805) / 0.95047;
    let Y = (rn * 0.2126 + gn * 0.7152 + bn * 0.0722);
    let Z = (rn * 0.0193 + gn * 0.1192 + bn * 0.9505) / 1.08883;
    const f = t => (t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116);
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  }

  function deltaE(r1, g1, b1, r2, g2, b2) {
    const [l1, a1, b1v] = rgbToLab(r1, g1, b1);
    const [l2, a2, b2v] = rgbToLab(r2, g2, b2);
    return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1v - b2v) ** 2);
  }

  /* ---------------- 界面切换 ---------------- */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToModeSelect() {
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
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetSwatch', 'playersArea', 'compareArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.round = 0;
    setScores(0, 0);
    buildPlayers(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.roundActive = false;
    setScores(0, 0);
  }

  /* ---------------- 玩家状态读写 ---------------- */
  const getH = p => (p === 1 ? state.p1H : state.p2H);
  const getS = p => (p === 1 ? state.p1S : state.p2S);
  const getV = p => (p === 1 ? state.p1V : state.p2V);
  function setHSV(p, h, s, v) {
    if (p === 1) { state.p1H = h; state.p1S = s; state.p1V = v; }
    else { state.p2H = h; state.p2S = s; state.p2V = v; }
  }
  const playerRgb = p => hsvToRgb(getH(p), getS(p), getV(p));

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
          <div class="hue-bar" id="hueBar_p${p}" role="slider" aria-label="色相" aria-valuemin="0" aria-valuemax="360">
            <div class="hue-thumb" id="hueThumb_p${p}"></div>
          </div>
          <div class="sv-canvas" id="svCanvas_p${p}" aria-label="饱和度与明度">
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
    css(`preview_p${p}`, 'backgroundColor', rgbToHex(r, g, b));
    setText(`hueLabel_p${p}`, `H:${Math.round(getH(p))}° S:${Math.round(getS(p))}% V:${Math.round(getV(p))}%`);

    const bar = el(`hueBar_p${p}`);
    if (bar) {
      const w = bar.getBoundingClientRect().width || 1;
      css(`hueThumb_p${p}`, 'left', (clamp(getH(p), 0, 360) / 360 * w) + 'px');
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
      start: e => { if (!state.roundActive) return false; pickHue(e); return true; },
      move: pickHue,
    });
    drag(svBox, {
      start: e => { if (!state.roundActive) return false; pickSV(e); return true; },
      move: pickSV,
    });
  }

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetR = randInt(0, 255);
    state.targetG = randInt(0, 255);
    state.targetB = randInt(0, 255);
    // 每回合随机起点，避免“不动就赢”
    state.p1H = randInt(0, 359); state.p1S = 50; state.p1V = 80;
    state.p2H = randInt(0, 359); state.p2S = 50; state.p2V = 80;
    state.roundActive = true;

    show('targetLabel', 'targetSwatch', 'playersArea');
    css('targetSwatch', 'backgroundColor', rgbToHex(state.targetR, state.targetG, state.targetB));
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
  }

  function confirmColor() {
    if (!state.roundActive) return;
    state.roundActive = false;
    buzz();

    const [r1, g1, b1] = playerRgb(1);
    const d1 = deltaE(r1, g1, b1, state.targetR, state.targetG, state.targetB);
    if (state.mode === 'solo') {
      handleSoloResult(d1, r1, g1, b1);
    } else {
      const [r2, g2, b2] = playerRgb(2);
      handleBattleResult(d1, deltaE(r2, g2, b2, state.targetR, state.targetG, state.targetB));
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(de, r, g, b) {
    state.p1History.push(de);
    const g0 = grade(GRADE, de);
    setHTML('compareArea', `
      <div class="compare-item"><div class="compare-label">目标</div><div class="compare-swatch" id="cmpT"></div></div>
      <div class="compare-item"><div class="compare-label">你的</div><div class="compare-swatch" id="cmpM"></div></div>`);
    css('cmpT', 'backgroundColor', rgbToHex(state.targetR, state.targetG, state.targetB));
    css('cmpM', 'backgroundColor', rgbToHex(r, g, b));
    show('compareArea');
    soloFeedback('ΔE ' + de.toFixed(1), de.toFixed(1), g0);
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
  }

  function handleBattleResult(d1, d2) {
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    setScores(state.p1Score, state.p2Score);

    battleRound({
      p1: { text: `ΔE ${d1.toFixed(1)}`, color: diffClass(d1) },
      p2: { text: `ΔE ${d2.toFixed(1)}`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
    });

    hide('btnConfirm');
    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showBattleFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点击「下一回合」继续比赛！');
  }

  function diffClass(d) { return d <= 2 ? 'text-green' : d <= 8 ? 'text-yellow' : 'text-red'; }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect();closeModal();');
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
