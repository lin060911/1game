/* =============================================================
 * 📐 角一把（V2）—— 用无刻度量角器得到目标角度
 * V2 升级：0.1° 连续精度、同心辅助圆、渐变扇形、
 *           抓取手柄相对拖动 / 盘内点击定位、结算显影目标角
 * 注意：圆盘不绘制任何角度刻度，避免给玩家提示
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, localPoint, drag, grade, buzz, bagInt, createTracker, sfx,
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
  const CX = SIZE / 2;
  const CY = SIZE / 2;
  const BASE_R = 118;      // 可动边半径
  const RING_R = 150;      // 外盘
  const HANDLE_R = 15;

  const nextTarget = bagInt(1, 359);
  const tracker = createTracker('angle', { format: v => Number(v).toFixed(1) + '°' });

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
    roundActive: false,
    revealed: false,
    log: [],
  };

  const views = [];

  /* ---------------- 角度工具 ---------------- */
  function angleDiff(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }
  const norm360 = d => {
    const v = d % 360;
    return v < 0 ? v + 360 : v;
  };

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
    tip('点击「开始」生成目标角度');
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
    tip('双人 Battle 已就绪！点击「开始」生成目标角度');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetDisplay', 'protractorArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.roundActive = false;
    state.revealed = false;
    state.log = [];
    tracker.reset();
    setScores(0, 0);
    buildProtractor(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.roundActive = false;
    state.revealed = false;
    state.log = [];
    setScores(0, 0);
  }

  function buildProtractor(count) {
    const area = el('protractorArea');
    if (!area) return;
    area.innerHTML = '';
    views.length = 0;
    state.p1Angle = 0;
    state.p2Angle = 0;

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
                  aria-label="玩家${pNum}角度" aria-valuemin="0" aria-valuemax="359" aria-valuenow="0"></canvas>
        </div>`;
      area.appendChild(wrapper);

      const get = () => (pNum === 1 ? state.p1Angle : state.p2Angle);
      const set = v => {
        const a = norm360(v);
        if (pNum === 1) state.p1Angle = a; else state.p2Angle = a;
        const canvas = el(`canvas_p${pNum}`);
        if (canvas) canvas.setAttribute('aria-valuenow', Math.round(a));
      };
      views.push(mountProtractor(`canvas_p${pNum}`, pNum, get, set));
    }
  }

  /* ---------------- 量角器绘制 + 交互 ---------------- */
  function mountProtractor(canvasId, pNum, getAngle, setAngle) {
    const canvas = el(canvasId);
    const ctx = prepCanvas(canvas, SIZE, SIZE);
    const noop = () => {};
    if (!canvas || !ctx) return noop;

    const hue = pNum === 1 ? [91, 156, 255] : [53, 227, 155];
    const rgb = hue.join(',');
    const color = `rgb(${rgb})`;
    const cx = CX;
    const cy = CY;

    let dragging = false;
    let grab = null;

    function handlePos() {
      const rad = getAngle() * Math.PI / 180;
      return { x: cx + BASE_R * Math.cos(rad), y: cy - BASE_R * Math.sin(rad) };
    }

    function drawArrow(x1, y1, x2, y2, fill) {
      const headLen = 11;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(ang - 0.42), y2 - headLen * Math.sin(ang - 0.42));
      ctx.lineTo(x2 - headLen * Math.cos(ang + 0.42), y2 - headLen * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }

    function draw() {
      const angle = getAngle();
      const rad = angle * Math.PI / 180;
      ctx.clearRect(0, 0, SIZE, SIZE);

      /* 外盘 */
      ctx.beginPath();
      ctx.arc(cx, cy, RING_R, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      /* 刻度环已移除：无刻度量角器不提供任何角度参考，避免提示性信息 */

      /* 同心辅助圆 */
      [60, 92].forEach(rr => {
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
        ctx.lineWidth = 1;
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.setLineDash([3, 6]);
      ctx.arc(cx, cy, BASE_R, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      /* 渐变色扇形 */
      if (angle > 0.08) {
        const gd = ctx.createRadialGradient(cx, cy, 8, cx, cy, BASE_R);
        gd.addColorStop(0, `rgba(${rgb}, 0.28)`);
        gd.addColorStop(0.65, `rgba(${rgb}, 0.12)`);
        gd.addColorStop(1, `rgba(${rgb}, 0.04)`);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, BASE_R, 0, -rad, true);
        ctx.closePath();
        ctx.fillStyle = gd;
        ctx.fill();

        /* 夹角弧 */
        ctx.beginPath();
        ctx.arc(cx, cy, 58, 0, -rad, true);
        ctx.strokeStyle = 'rgba(255, 212, 94, 0.85)';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      /* 固定边（0°） */
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + BASE_R - 8, cy);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.74)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();
      drawArrow(cx + BASE_R - 22, cy, cx + BASE_R - 1, cy, 'rgba(255, 255, 255, 0.82)');

      /* 结算后显影目标角（黄色虚线） */
      if (state.revealed) {
        const tr = state.targetAngle * Math.PI / 180;
        const tx = cx + 108 * Math.cos(tr);
        const ty = cy - 108 * Math.sin(tr);
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.strokeStyle = 'rgba(255, 212, 94, 0.92)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(tx, ty, 4.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd45e';
        ctx.fill();
        ctx.restore();
      }

      /* 可动边 */
      const h = handlePos();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();

      /* 圆心 */
      ctx.beginPath();
      ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();

      /* 手柄 */
      if (dragging) {
        ctx.beginPath();
        ctx.arc(h.x, h.y, HANDLE_R + 8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, 0.16)`;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(h.x, h.y, dragging ? HANDLE_R + 1.5 : HANDLE_R, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.shadowColor = `rgba(${rgb}, 0.75)`;
      ctx.shadowBlur = dragging ? 22 : 14;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(h.x, h.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fill();
    }

    function pointerAngle(pos) {
      return Math.atan2(-(pos.y - cy), pos.x - cx) * 180 / Math.PI;
    }

    function updateFromPoint(pos) {
      setAngle(pointerAngle(pos));
      draw();
    }

    drag(canvas, {
      start: e => {
        if (!state.roundActive) return false;
        const pos = localPoint(canvas, e, SIZE);
        const dist = Math.hypot(pos.x - cx, pos.y - cy);
        const h = handlePos();
        const near = Math.hypot(pos.x - h.x, pos.y - h.y) <= HANDLE_R + 12;
        if (!near && dist > RING_R) return false;

        if (near && dist > 4) {
          // 抓住手柄：相对拖动，不会因抓点偏移而跳角
          grab = { mode: 'handle', startPtr: pointerAngle(pos), startVal: getAngle() };
        } else {
          // 点击盘内：直接定位到指针方向，随后继续跟随
          grab = { mode: 'abs' };
          updateFromPoint(pos);
        }
        dragging = true;
        draw();
        buzz(6);
        sfx.tick();
        return true;
      },
      move: e => {
        if (!grab) return;
        const pos = localPoint(canvas, e, SIZE);
        if (grab.mode === 'handle') {
          const delta = pointerAngle(pos) - grab.startPtr;
          setAngle(grab.startVal + delta);
          draw();
        } else {
          updateFromPoint(pos);
        }
      },
      end: () => {
        if (!grab) return;
        grab = null;
        dragging = false;
        draw();
      },
    });

    /* 键盘微调：方向键 ±1°（Shift ±5°） */
    on(canvas, 'keydown', e => {
      if (!state.roundActive) return;
      const step = e.shiftKey ? 5 : 1;
      let delta = 0;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -step;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = step;
      else return;
      e.preventDefault();
      setAngle(getAngle() + delta);
      draw();
      sfx.tick();
    });

    draw();
    return draw;
  }

  const redrawAll = () => views.forEach(fn => fn());

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetAngle = nextTarget();
    state.p1Angle = 0;
    state.p2Angle = 0;
    state.revealed = false;
    state.roundActive = true;

    show('targetLabel', 'targetDisplay', 'protractorArea');
    setText('targetDisplay', state.targetAngle + '°');
    hide('btnStart', 'btnNext');
    show('btnConfirm');
    clearResult();
    [1, 2].forEach(p => {
      const cv = el(`canvas_p${p}`);
      if (cv) cv.setAttribute('aria-valuenow', 0);
    });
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
    sfx.press();
  }

  function confirmAngle() {
    if (!state.roundActive) return;
    state.roundActive = false;
    state.revealed = true;
    redrawAll();   // 显影目标角
    buzz();
    sfx.lock();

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
    const g = grade(GRADE, diff);
    tracker.push(diff, diff <= 3);
    soloFeedback(state.p1Angle.toFixed(1) + '°', diff.toFixed(1) + '°', g, tracker.summary());
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
    sfx.grade(g.label);
  }

  function handleBattleResult(d1, d2) {
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    battleRound({
      p1: { text: `${state.p1Angle.toFixed(1)}°<span class="text-gray">（误差 ${d1.toFixed(1)}°）</span>`, color: diffClass(d1) },
      p2: { text: `${state.p2Angle.toFixed(1)}°<span class="text-gray">（误差 ${d2.toFixed(1)}°）</span>`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: `🎯 目标角度 ${state.targetAngle}° · 黄色虚线为正确答案`,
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

  /* ---------------- 对外暴露 ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.confirmAngle = confirmAngle;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
