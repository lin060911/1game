/* =============================================================
 * 🪜 梯一把 —— 肉眼估长度，拉伸梯子放倒命中目标
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, randInt, clamp, lerp, easeOutCubic, tip, closeModal,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, loop, drag, grade, buzz,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  const GRADE = [
    [3, 'S+', 'text-skyblue'],
    [10, 'S', 'text-orange'],
    [25, 'A', 'text-purple'],
    [60, 'B', 'text-blue'],
    [100, 'C', 'text-red'],
  ];
  const CANVAS_W = 520;
  const CANVAS_H = 460;
  const START_X = 70;
  const MAX_TARGET = 400;
  const MIN_TARGET = 60;
  const MAX_LEN = 500;
  const EXTEND_SPEED = 130;
  const DROP_DURATION = 0.6;

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetDist: 0,
    p1Len: 0, p1Angle: -90,
    p2Len: 0, p2Angle: -90,
    p1Score: 0, p2Score: 0,
    p1History: [],
    roundActive: false,
    animating: { 1: false, 2: false },
    dropped: { 1: false, 2: false },
  };

  const views = { 1: () => {}, 2: () => {} };
  const holds = { 1: null, 2: null };

  /* ---------------- 界面切换 ---------------- */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToLadderMenu() {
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
    tip('点击「开始」生成目标点');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI(2);
    tip('双人 Battle 已就绪！点击「开始」生成目标点');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('ladderArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.round = 0;
    setScores(0, 0);
    buildLadders(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.roundActive = false;
    state.targetDist = 0;
    resetLadder(1);
    resetLadder(2);
    setScores(0, 0);
  }

  function resetLadder(p) {
    state['p' + p + 'Len'] = 0;
    state['p' + p + 'Angle'] = -90;
    state.animating[p] = false;
    state.dropped[p] = false;
    if (holds[p]) holds[p].stop();
  }

  function buildLadders(count) {
    const area = el('ladderArea');
    if (!area) return;
    area.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const wrap = document.createElement('div');
      wrap.className = 'ladder-wrapper';
      wrap.innerHTML = `
        <div class="ladder-name ${p === 1 ? 'p1' : 'p2'}">${count === 1 ? '🪜 你的梯子' : `玩家 ${p}`}</div>
        <div class="canvas-container">
          <canvas id="ladder_canvas_p${p}" aria-label="玩家${p}梯子"></canvas>
        </div>
        <div class="ladder-hint">长按画布向上拉伸，松手放倒</div>`;
      area.appendChild(wrap);

      resetLadder(p);
      views[p] = mountLadder(`ladder_canvas_p${p}`, p);
    }
  }

  /* ---------------- 绘制 + 交互 ---------------- */
  function mountLadder(canvasId, p) {
    const canvas = el(canvasId);
    const ctx = prepCanvas(canvas, CANVAS_W, CANVAS_H);
    const noop = () => {};
    if (!canvas || !ctx) return noop;

    const W = CANVAS_W;
    const H = CANVAS_H;
    const baseY = H - 46;
    const sx = START_X;
    const sy = baseY;
    const color = p === 1 ? '#5b9cff' : '#35e39b';

    const getLen = () => state['p' + p + 'Len'];
    const setLen = v => { state['p' + p + 'Len'] = v; };
    const getAngle = () => state['p' + p + 'Angle'];
    const setAngle = v => { state['p' + p + 'Angle'] = v; };

    function draw() {
      ctx.clearRect(0, 0, W, H);

      // 地面
      ctx.beginPath();
      ctx.moveTo(16, baseY);
      ctx.lineTo(W - 16, baseY);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 起点
      ctx.beginPath();
      ctx.arc(sx, sy, 8, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 目标点（始终可见，便于对照）
      if (state.targetDist > 0) {
        const tx = sx + state.targetDist;
        ctx.beginPath();
        ctx.arc(tx, baseY, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd45e';
        ctx.shadowColor = 'rgba(255,212,94,0.6)';
        ctx.shadowBlur = 16;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tx, baseY - 6);
        ctx.lineTo(tx, baseY + 6);
        ctx.strokeStyle = 'rgba(255,212,94,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 梯子
      const len = getLen();
      if (len > 0.5) {
        const rad = getAngle() * Math.PI / 180;
        const ex = sx + len * Math.cos(rad);
        const ey = sy + len * Math.sin(rad);

        const grad = ctx.createLinearGradient(sx, sy, ex, ey);
        grad.addColorStop(0, color + 'dd');
        grad.addColorStop(1, color + '66');

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(ex, ey, 6, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // 长按伸长
    const hold = loop(dt => {
      const next = clamp(getLen() + EXTEND_SPEED * dt, 0, MAX_LEN);
      setLen(next);
      setAngle(-90);
      draw();
      if (next >= MAX_LEN) { drop(p); return true; }
      return false;
    }, { onPause: () => drop(p) });   // 切后台视为松手
    holds[p] = hold;

    drag(canvas, {
      start: () => {
        if (!state.roundActive || state.dropped[p] || state.animating[p]) return false;
        hold.start();
        return true;
      },
      end: () => { hold.stop(); drop(p); },
    });

    draw();
    return draw;
  }

  /** 松手 / 到顶：放倒梯子 */
  function drop(p) {
    if (state.dropped[p] || state.animating[p]) return;
    if (!state.roundActive) return;

    const releaseLen = clamp(state['p' + p + 'Len'], 0, MAX_LEN);
    if (holds[p]) holds[p].stop();
    buzz();

    if (releaseLen <= 0.5) {          // 没拉就松手，直接判定
      state.dropped[p] = true;
      state['p' + p + 'Angle'] = 0;
      views[p]();
      afterDrop(p);
      return;
    }

    state.animating[p] = true;
    let t = 0;
    loop(dt => {
      t = clamp(t + dt / DROP_DURATION, 0, 1);
      state['p' + p + 'Angle'] = lerp(-90, 0, easeOutCubic(t));
      state['p' + p + 'Len'] = releaseLen;
      views[p]();
      if (t >= 1) {
        state['p' + p + 'Angle'] = 0;
        state['p' + p + 'Len'] = releaseLen;
        state.animating[p] = false;
        state.dropped[p] = true;
        views[p]();
        afterDrop(p);
        return true;
      }
      return false;
    }).start();
  }

  function afterDrop(p) {
    if (!state.roundActive) return;
    if (state.mode === 'solo') {
      setTimeout(confirmLadder, 260);
    } else if (state.dropped[1] && state.dropped[2]) {
      setTimeout(confirmLadder, 320);
    } else {
      tip(`🪜 玩家${p} 已放倒，等待玩家${p === 1 ? 2 : 1}…`);
    }
  }

  const redrawAll = () => { views[1](); views[2](); };

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetDist = randInt(MIN_TARGET, MAX_TARGET);
    resetLadder(1);
    resetLadder(2);
    state.roundActive = true;

    show('ladderArea');
    hide('btnStart', 'btnConfirm', 'btnNext');
    clearResult();
    redrawAll();

    if (state.mode === 'solo') {
      tip('🪜 目标已生成！长按画布向上拉伸梯子，松手自动放倒');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('🪜 目标已生成！两人分别拉伸各自梯子，都放倒后自动结算');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
  }

  function confirmLadder() {
    if (!state.roundActive) return;
    state.roundActive = false;

    const v1 = Math.round(clamp(state.p1Len, 0, MAX_LEN));
    const d1 = Math.abs(v1 - state.targetDist);
    if (state.mode === 'solo') {
      handleSoloResult(v1, d1);
    } else {
      const v2 = Math.round(clamp(state.p2Len, 0, MAX_LEN));
      handleBattleResult(v1, v2, d1, Math.abs(v2 - state.targetDist));
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showFinal(); return; }
    startRound();
  }

  function handleSoloResult(len, diff) {
    state.p1History.push(diff);
    const g = grade(GRADE, diff);
    soloFeedback(`${len}px <span class="text-gray">/ 目标 ${state.targetDist}px</span>`, diff + 'px', g);
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
  }

  function handleBattleResult(v1, v2, d1, d2) {
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    setScores(state.p1Score, state.p2Score);

    battleRound({
      title: `⚔️ 本回合结果 · 目标 ${state.targetDist}px`,
      p1: { text: `${v1}px<span class="text-gray">（误差 ${d1}px）</span>`, color: diffClass(d1) },
      p2: { text: `${v2}px<span class="text-gray">（误差 ${d2}px）</span>`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
    });

    hide('btnConfirm');
    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点击「下一回合」继续比赛！');
  }

  function diffClass(d) { return d <= 15 ? 'text-green' : d <= 60 ? 'text-yellow' : 'text-red'; }

  function showFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToLadderMenu();closeModal();');
    hide('btnNext');
    show('btnStart');
  }

  /* ---------------- 对外暴露 ---------------- */
  window.startLadderSolo = startSolo;
  window.backToLadderMenu = backToLadderMenu;
  window.startLadderRound = startRound;
  window.confirmLadder = confirmLadder;
  window.nextLadderRound = nextRound;
  window.closeLadderModal = closeModal;
  window.showLadderBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
