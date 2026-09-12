/* =============================================================
 * 📐 角一把 —— 用无刻度量角器得到目标角度
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, randInt, tip, closeModal,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, localPoint, drag, grade, buzz,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  const GRADE = [
    [1, 'S+', 'text-skyblue'],
    [3, 'S', 'text-orange'],
    [5, 'A', 'text-purple'],
    [10, 'B', 'text-blue'],
    [20, 'C', 'text-red'],
  ];
  const SIZE = 320;
  const RADIUS = 130;
  const HANDLE_R = 16;

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetAngle: 0,
    p1Angle: 0,
    p2Angle: 0,
    p1Score: 0,
    p2Score: 0,
    p1History: [],
    roundActive: false,
  };

  const views = [];

  /* ---------------- 角度工具 ---------------- */
  function angleDiff(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }
  const norm360 = d => ((Math.round(d) % 360) + 360) % 360;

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
    tip('点击「开始」生成目标角度');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI(2);
    tip('双人 Battle 已就绪！点击「开始」生成目标角度');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetDisplay', 'protractorArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.round = 0;
    setScores(0, 0);
    buildProtractor(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.roundActive = false;
    setScores(0, 0);
  }

  function buildProtractor(count) {
    const area = el('protractorArea');
    if (!area) return;
    area.innerHTML = '';
    views.length = 0;

    for (let i = 0; i < count; i++) {
      const pNum = i + 1;
      const wrapper = document.createElement('div');
      wrapper.className = 'protractor-wrapper';
      wrapper.innerHTML = `
        <div class="protractor-name ${pNum === 1 ? 'p1' : 'p2'}">
          ${count === 1 ? '🎯 你的量角器' : `玩家 ${pNum}`}
        </div>
        <div class="canvas-container">
          <canvas id="canvas_p${pNum}" tabindex="0" role="slider"
                  aria-label="玩家${pNum}角度" aria-valuemin="0" aria-valuemax="359"></canvas>
        </div>`;
      area.appendChild(wrapper);

      const get = () => (pNum === 1 ? state.p1Angle : state.p2Angle);
      const set = v => {
        const a = norm360(v);
        if (pNum === 1) state.p1Angle = a; else state.p2Angle = a;
        const canvas = el(`canvas_p${pNum}`);
        if (canvas) canvas.setAttribute('aria-valuenow', a);
      };
      state.p1Angle = 0;
      state.p2Angle = 0;
      views.push(mountProtractor(`canvas_p${pNum}`, get, set));
    }
  }

  /* ---------------- 量角器绘制 + 交互 ---------------- */
  function mountProtractor(canvasId, getAngle, setAngle) {
    const canvas = el(canvasId);
    const ctx = prepCanvas(canvas, SIZE, SIZE);
    const noop = () => {};
    if (!canvas || !ctx) return noop;

    const cx = SIZE / 2;
    const cy = SIZE / 2;

    function handlePos() {
      const rad = getAngle() * Math.PI / 180;
      return { x: cx + RADIUS * Math.cos(rad), y: cy - RADIUS * Math.sin(rad) };
    }

    function drawArrow(x1, y1, x2, y2, color) {
      const headLen = 12;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(ang - 0.4), y2 - headLen * Math.sin(ang - 0.4));
      ctx.lineTo(x2 - headLen * Math.cos(ang + 0.4), y2 - headLen * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }

    function draw() {
      const angle = getAngle();
      ctx.clearRect(0, 0, SIZE, SIZE);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, RADIUS + 24, 0, Math.PI * 2);
      ctx.clip();

      ctx.beginPath();
      ctx.arc(cx, cy, RADIUS + 20, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, RADIUS, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 固定边（0°）
      const fx = cx + RADIUS;
      const fy = cy;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(fx, fy);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 3;
      ctx.stroke();
      drawArrow(cx, cy, fx, fy, 'rgba(255,255,255,0.7)');

      // 可动边
      const h = handlePos();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = '#5b9cff';
      ctx.lineWidth = 3;
      ctx.stroke();
      drawArrow(cx, cy, h.x, h.y, '#5b9cff');

      // 夹角弧
      ctx.beginPath();
      ctx.arc(cx, cy, 50, 0, -angle * Math.PI / 180, true);
      ctx.strokeStyle = 'rgba(255, 212, 94, 0.75)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // 圆心
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();

      // 手柄
      ctx.beginPath();
      ctx.arc(h.x, h.y, HANDLE_R, 0, Math.PI * 2);
      ctx.fillStyle = '#5b9cff';
      ctx.shadowColor = 'rgba(91,156,255,0.6)';
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
    }

    drag(canvas, {
      start: e => {
        if (!state.roundActive) return false;
        const pos = localPoint(canvas, e, SIZE);
        const h = handlePos();
        // 允许直接抓手柄，或点圆内任意位置快速定位
        const near = Math.hypot(pos.x - h.x, pos.y - h.y) <= HANDLE_R + 8;
        const inDisc = Math.hypot(pos.x - cx, pos.y - cy) <= RADIUS + 16;
        if (!near && !inDisc) return false;
        buzz(6);
        if (inDisc) updateFromPoint(pos);
        return true;
      },
      move: e => updateFromPoint(localPoint(canvas, e, SIZE)),
    });

    function updateFromPoint(pos) {
      const deg = Math.atan2(-(pos.y - cy), pos.x - cx) * 180 / Math.PI;
      setAngle(deg);
      draw();
    }

    // 键盘微调：方向键 ±1°（Shift 加速）
    canvas.addEventListener('keydown', e => {
      const step = e.shiftKey ? 10 : 1;
      let delta = 0;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -step;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = step;
      else return;
      e.preventDefault();
      setAngle(getAngle() + delta);
      draw();
    });

    draw();
    return draw;
  }

  const redrawAll = () => views.forEach(fn => fn());

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetAngle = randInt(1, 359);   // 避开 0/360，防止“不动就满分”
    state.p1Angle = 0;
    state.p2Angle = 0;
    state.roundActive = true;

    show('targetLabel', 'targetDisplay', 'protractorArea');
    setText('targetDisplay', state.targetAngle + '°');
    hide('btnStart', 'btnNext');
    show('btnConfirm');
    clearResult();
    redrawAll();

    if (state.mode === 'solo') {
      tip('🎯 目标角度已生成！拖动圆点（或点圆盘）调整角度，然后点「确定」');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('🎯 目标角度已生成！两名玩家分别调整量角器，都准备好后点「确定」');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
  }

  function confirmAngle() {
    if (!state.roundActive) return;
    state.roundActive = false;
    buzz();

    const diff1 = angleDiff(state.p1Angle, state.targetAngle);
    if (state.mode === 'solo') {
      handleSoloResult(diff1);
    } else {
      handleBattleResult(diff1, angleDiff(state.p2Angle, state.targetAngle));
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(diff) {
    state.p1History.push(diff);
    soloFeedback(Math.round(state.p1Angle) + '°', diff.toFixed(1) + '°', grade(GRADE, diff));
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
      p1: { text: `${Math.round(state.p1Angle)}°<span class="text-gray">（误差 ${d1.toFixed(1)}°）</span>`, color: diffClass(d1) },
      p2: { text: `${Math.round(state.p2Angle)}°<span class="text-gray">（误差 ${d2.toFixed(1)}°）</span>`, color: diffClass(d2) },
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

  function diffClass(d) { return d <= 3 ? 'text-green' : d <= 10 ? 'text-yellow' : 'text-red'; }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect();closeModal();');
    hide('btnNext');
    show('btnStart');
  }

  /* ---------------- 对外暴露 ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.confirmAngle = confirmAngle;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
