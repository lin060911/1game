/* =============================================================
 * 💧 水一把 —— 用无刻度杯子接住目标水位
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, randInt, clamp, tip, closeModal,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, drag, loop, grade, buzz,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  const GRADE = [
    [1, 'S+', 'text-skyblue'],
    [3, 'S', 'text-orange'],
    [5, 'A', 'text-purple'],
    [10, 'B', 'text-blue'],
    [20, 'C', 'text-red'],
  ];
  const CUP_W = 160;
  const CUP_H = 260;
  const MAX_PCT = 115;      // 允许溢出一点，最终按 100 封顶
  const FILL_SPEED = 22;    // 每秒水位
  const MIN_TARGET = 10;
  const MAX_TARGET = 95;

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetPct: 0,
    p1Pct: 0,
    p2Pct: 0,
    p1Score: 0,
    p2Score: 0,
    p1History: [],
    roundActive: false,
  };

  const views = [];   // 所有杯子的重绘函数
  const fills = [];   // 所有注水循环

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
    tip('点击「开始」生成目标水位');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI(2);
    tip('双人 Battle 已就绪！点击「开始」生成目标水位');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetDisplay', 'cupsArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.round = 0;
    state.p1Pct = 0;
    state.p2Pct = 0;
    setScores(0, 0);
    buildCups(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.p1History = [];
    state.roundActive = false;
    fills.forEach(f => f.stop());
    setScores(0, 0);
  }

  function buildCups(count) {
    const area = el('cupsArea');
    if (!area) return;
    area.innerHTML = '';
    views.length = 0;
    fills.forEach(f => f.stop());
    fills.length = 0;

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const wrap = document.createElement('div');
      wrap.className = 'cup-wrapper';
      wrap.innerHTML = `
        <div class="cup-name ${p === 1 ? 'p1' : 'p2'}">${count === 1 ? '🥤 你的水杯' : `玩家 ${p}`}</div>
        <div class="canvas-container"><canvas id="canvas_p${p}" aria-label="玩家${p}水杯"></canvas></div>
        <div class="hold-hint">长按注水 ↑</div>`;
      area.appendChild(wrap);

      const get = () => (p === 1 ? state.p1Pct : state.p2Pct);
      const set = v => { if (p === 1) state.p1Pct = v; else state.p2Pct = v; };
      views.push(mountCup(`canvas_p${p}`, get, set));
    }
  }

  /* ---------------- 杯子绘制 + 交互 ---------------- */
  function mountCup(canvasId, getPct, setPct) {
    const canvas = el(canvasId);
    const ctx = prepCanvas(canvas, CUP_W, CUP_H);
    const noop = () => {};
    if (!canvas || !ctx) return noop;

    const W = CUP_W;
    const H = CUP_H;
    const padX = 30;
    const cupW = W - padX * 2;
    const cupTop = 30;
    const cupBot = H - 20;
    const cupH = cupBot - cupTop;
    const leftX = padX;
    const rightX = W - padX;

    function draw() {
      const raw = clamp(getPct(), 0, MAX_PCT);
      const pct = clamp(raw, 0, 100);
      const overflow = raw > 100;

      ctx.clearRect(0, 0, W, H);

      if (pct > 0) {
        const fillH = (pct / 100) * cupH;
        const waterTop = cupBot - fillH;

        ctx.save();
        ctx.beginPath();
        ctx.rect(leftX, waterTop, cupW, fillH);
        ctx.clip();

        const g = ctx.createLinearGradient(0, waterTop, 0, cupBot);
        g.addColorStop(0, 'rgba(0,255,200,0.5)');
        g.addColorStop(0.4, 'rgba(0,180,255,0.6)');
        g.addColorStop(1, 'rgba(0,100,200,0.75)');
        ctx.fillStyle = g;
        ctx.fillRect(leftX - 2, waterTop, cupW + 4, fillH + 2);

        ctx.beginPath();
        ctx.moveTo(leftX, waterTop);
        ctx.lineTo(rightX, waterTop);
        ctx.strokeStyle = 'rgba(150,230,255,0.65)';
        ctx.lineWidth = 2;
        ctx.stroke();

        const bubbles = Math.min(24, Math.floor(pct / 6));
        for (let i = 0; i < bubbles; i++) {
          ctx.beginPath();
          ctx.arc(leftX + cupW * Math.random(), waterTop + 4 + Math.random() * fillH * 0.85,
            1 + Math.random() * 2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(200,240,255,${0.15 + Math.random() * 0.2})`;
          ctx.fill();
        }
        ctx.restore();
      }

      if (overflow) {
        const extra = clamp(raw - 100, 0, 12);
        ctx.beginPath();
        ctx.ellipse(W / 2, cupTop - extra * 1.8, cupW * 0.4 * (extra / 12), 3, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0,200,255,${0.2 + extra * 0.04})`;
        ctx.fill();
      }

      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.moveTo(leftX, cupTop); ctx.lineTo(leftX, cupBot);
      ctx.moveTo(rightX, cupTop); ctx.lineTo(rightX, cupBot);
      ctx.moveTo(leftX, cupBot); ctx.lineTo(rightX, cupBot);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(leftX, cupTop);
      ctx.lineTo(rightX, cupTop);
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const fill = loop(dt => {
      const next = Math.min(getPct() + FILL_SPEED * dt, MAX_PCT);
      setPct(next);
      draw();
      if (next >= MAX_PCT) { buzz(12); return true; }   // 满了自动停，等玩家确定
      return false;
    }, { pauseOnHidden: true });
    fills.push(fill);

    drag(canvas, {
      start: () => {
        if (!state.roundActive) return false;   // 未开始回合时忽略
        fill.start();
        return true;
      },
      end: () => fill.stop(),
    });

    draw();
    return draw;
  }

  const redrawAll = () => views.forEach(fn => fn());

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetPct = randInt(MIN_TARGET, MAX_TARGET);
    state.p1Pct = 0;
    state.p2Pct = 0;
    state.roundActive = true;

    show('targetLabel', 'targetDisplay', 'cupsArea');
    setText('targetDisplay', state.targetPct + '%');
    hide('btnStart', 'btnNext');
    show('btnConfirm');
    clearResult();
    redrawAll();

    if (state.mode === 'solo') {
      tip('💧 目标已生成！长按水杯注水，松手锁定，尽量接近目标');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('💧 目标已生成！两名玩家分别长按各自杯子注水，准备好后点「确定」');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
  }

  function confirmWater() {
    if (!state.roundActive) return;
    state.roundActive = false;
    fills.forEach(f => f.stop());
    buzz();

    const p1 = Math.round(clamp(state.p1Pct, 0, 100));
    const d1 = Math.abs(p1 - state.targetPct);

    if (state.mode === 'solo') {
      handleSoloResult(p1, d1);
    } else {
      const p2 = Math.round(clamp(state.p2Pct, 0, 100));
      handleBattleResult(p1, p2, d1, Math.abs(p2 - state.targetPct));
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(pct, diff) {
    state.p1History.push(diff);
    soloFeedback(pct + '%', diff.toFixed(1) + '%', grade(GRADE, diff));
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
      p1: { text: `${v1}%<span class="text-gray">（误差 ${d1.toFixed(1)}%）</span>`, color: diffClass(d1) },
      p2: { text: `${v2}%<span class="text-gray">（误差 ${d2.toFixed(1)}%）</span>`, color: diffClass(d2) },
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

  /* ---------------- 对外暴露（供 HTML onclick 使用） ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.confirmWater = confirmWater;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
