/* =============================================================
 * 🪜 梯一把（V2）—— 肉眼估长度，拉伸梯子放倒命中目标
 * V2 升级：绘制带双侧轨与横档的真实梯子、重力加速下落 + 落地
 *           轻微回弹与扬尘、目标点呼吸光晕、结算显示误差标尺、
 *           修正梯子超出画布的问题、支持键盘长按、成绩追踪
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, clamp, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, drag, loop, grade, buzz, bagInt, createTracker, sfx,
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
  const START_X = 60;
  const BASE_Y = 404;
  const MIN_TARGET = 60;
  const MAX_TARGET = 400;
  const MAX_LEN = 430;        // 60 + 430 = 490 < 520，梯子不会再被画布裁掉
  const EXTEND_SPEED = 120;   // 每秒伸长 px
  const RAIL_GAP = 6.5;       // 侧轨到中轴的距离
  const RUNG_STEP = 20;       // 横档间距
  const DROP_DURATION = 0.62; // 放倒动画时长（秒）

  const nextTarget = bagInt(MIN_TARGET, MAX_TARGET);
  const tracker = createTracker('ladder', { format: v => Math.round(v) + 'px' });

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetDist: 0,
    p1Score: 0,
    p2Score: 0,
    roundActive: false,
    log: [],
  };

  const ladders = { 1: null, 2: null };

  /* ---------------- 界面切换 ---------------- */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToLadderMenu() {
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
    tip('点击「开始」生成目标点');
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
    tip('双人 Battle 已就绪！点击「开始」生成目标点');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('ladderArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    stopAllLoops();
    [1, 2].forEach(p => { ladders[p] = null; });
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.roundActive = false;
    state.log = [];
    tracker.reset();
    setScores(0, 0);
    buildLadders(count);
  }

  function resetGame() {
    stopAllLoops();
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.roundActive = false;
    state.targetDist = 0;
    state.log = [];
    setScores(0, 0);
  }

  function buildLadders(count) {
    const area = el('ladderArea');
    if (!area) return;
    area.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const wrap = document.createElement('div');
      wrap.className = 'ladder-wrapper';
      const keyHint = count === 1 ? '或按住 <kbd>空格</kbd>' : `或按住 <kbd>${p === 1 ? 'F' : 'J'}</kbd>`;
      wrap.innerHTML = `
        <div class="ladder-name ${p === 1 ? 'p1' : 'p2'}">${count === 1 ? '🪜 你的梯子' : `玩家 ${p}`}</div>
        <div class="canvas-container">
          <canvas id="ladder_canvas_p${p}" aria-label="玩家${p}梯子"></canvas>
        </div>
        <div class="ladder-hint">长按画布 ${keyHint} 向上拉伸，松手放倒</div>`;
      area.appendChild(wrap);
      ladders[p] = mountLadder(`ladder_canvas_p${p}`, p);
    }
  }

  /* ---------------- 梯子对象 ---------------- */
  function resetLadder(l) {
    l.len = 0;
    l.angle = -90;
    l.holding = false;
    l.dropped = false;
    l.animating = false;
    l.t = 0;
    l.err = 0;
    l.revealed = false;
    l.dust.length = 0;
    if (l.loop) l.loop.stop();
  }

  function mountLadder(canvasId, p) {
    const canvas = el(canvasId);
    const ctx = prepCanvas(canvas, CANVAS_W, CANVAS_H);
    if (!canvas || !ctx) return null;

    const l = {
      p, canvas, ctx,
      color: p === 1 ? '#5b9cff' : '#35e39b',
      rgb: p === 1 ? '91, 156, 255' : '53, 227, 155',
      len: 0,
      angle: -90,
      holding: false,
      dropped: false,
      animating: false,
      t: 0,
      phase: Math.random() * 6,
      err: 0,
      revealed: false,
      dust: [],
      loop: null,
    };

    l.loop = loop(dt => {
      tickLadder(l, dt);
      return false;
    }, { pauseOnHidden: true, onPause: () => { if (l.holding) releaseHold(p); } });

    drag(canvas, {
      start: () => {
        if (!state.roundActive || l.dropped || l.animating) return false;
        setHold(p, true);
        return true;
      },
      end: () => releaseHold(p),
    });

    drawLadder(l);
    return l;
  }

  /* ---------------- 物理更新 ---------------- */
  function dropAngle(t) {
    // 前 82% 以重力加速度（二次）下落，最后 18% 轻微回弹后归位
    const FALL = 0.82;
    if (t < FALL) {
      const k = t / FALL;
      return -90 * (1 - k * k);
    }
    const k = (t - FALL) / (1 - FALL);
    return -Math.sin(k * Math.PI) * 4.2 * (1 - k);
  }

  function spawnDust(l) {
    const tx = START_X + l.len;
    for (let i = 0; i < 9; i++) {
      l.dust.push({
        x: tx + (Math.random() - 0.5) * 8,
        y: BASE_Y + 1,
        vx: (Math.random() - 0.5) * 70,
        vy: -12 - Math.random() * 34,
        r: 1 + Math.random() * 1.8,
        life: 0.42 + Math.random() * 0.16,
      });
    }
  }

  function tickLadder(l, dt) {
    l.phase += dt;

    if (l.holding && state.roundActive && !l.dropped && !l.animating) {
      l.len = clamp(l.len + EXTEND_SPEED * dt, 0, MAX_LEN);
      if (l.len >= MAX_LEN) {
        setHold(l.p, false);
        startDrop(l);
      }
    }

    if (l.animating) {
      l.t += dt / DROP_DURATION;
      if (l.t >= 1) {
        l.t = 1;
        l.angle = 0;
        l.animating = false;
        l.dropped = true;
        spawnDust(l);
        buzz(10);
        sfx.tone(110, 0.13, { type: 'sine', gain: 0.05, to: 68 });
        drawLadder(l);
        afterDrop(l.p);
        return;
      }
      l.angle = dropAngle(l.t);
    }

    for (let i = l.dust.length - 1; i >= 0; i--) {
      const d = l.dust[i];
      d.vy += 240 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.life -= dt;
      if (d.life <= 0) l.dust.splice(i, 1);
    }

    drawLadder(l);
  }

  /* ---------------- 绘制 ---------------- */
  function drawLadder(l) {
    const ctx = l.ctx;
    const W = CANVAS_W;
    const H = CANVAS_H;
    const sx = START_X;
    const sy = BASE_Y;
    const len = l.len;
    const color = l.color;
    const rgb = l.rgb;

    ctx.clearRect(0, 0, W, H);

    /* 地面 */
    ctx.beginPath();
    ctx.moveTo(16, sy);
    ctx.lineTo(W - 16, sy);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    /* 目标点（呼吸光晕 + 倒三角指针） */
    if (state.targetDist > 0) {
      const tx = sx + state.targetDist;
      const pulse = 0.5 + 0.5 * Math.sin(l.phase * 2.6);

      ctx.beginPath();
      ctx.arc(tx, sy, 15 + pulse * 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 212, 94, ${0.06 + 0.06 * (1 - pulse)})`;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(tx, sy - 33 - pulse * 4);
      ctx.lineTo(tx, sy - 11);
      ctx.strokeStyle = 'rgba(255, 212, 94, 0.34)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(tx, sy - 12);
      ctx.lineTo(tx - 5, sy - 21);
      ctx.lineTo(tx + 5, sy - 21);
      ctx.closePath();
      ctx.fillStyle = '#ffd45e';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(tx, sy, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd45e';
      ctx.shadowColor = 'rgba(255, 212, 94, 0.65)';
      ctx.shadowBlur = 16 + pulse * 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    /* 梯子本体 */
    if (len > 0.4) {
      const rad = l.angle * Math.PI / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      const nx = -uy;
      const ny = ux;
      const ex = sx + len * ux;
      const ey = sy + len * uy;

      // 投影
      ctx.beginPath();
      ctx.moveTo(sx, sy + 4);
      ctx.lineTo(sx + len * Math.cos(rad), sy + 4);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.26)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.stroke();

      // 两根侧轨
      [-1, 1].forEach(side => {
        const ox = nx * RAIL_GAP * side;
        const oy = ny * RAIL_GAP * side;
        const grad = ctx.createLinearGradient(sx + ox, sy + oy, ex + ox, ey + oy);
        grad.addColorStop(0, color);
        grad.addColorStop(1, `rgba(${rgb}, 0.7)`);
        ctx.beginPath();
        ctx.moveTo(sx + ox, sy + oy);
        ctx.lineTo(ex + ox, ey + oy);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.stroke();
      });

      // 横档
      ctx.strokeStyle = `rgba(${rgb}, 0.92)`;
      ctx.lineWidth = 3;
      for (let d = 14; d <= len - 6; d += RUNG_STEP) {
        const cx2 = sx + ux * d;
        const cy2 = sy + uy * d;
        ctx.beginPath();
        ctx.moveTo(cx2 - nx * (RAIL_GAP - 0.6), cy2 - ny * (RAIL_GAP - 0.6));
        ctx.lineTo(cx2 + nx * (RAIL_GAP - 0.6), cy2 + ny * (RAIL_GAP - 0.6));
        ctx.stroke();
      }

      // 顶端握把
      if (l.holding) {
        ctx.beginPath();
        ctx.arc(ex, ey, 11, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, 0.2)`;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    /* 起点底座 */
    ctx.beginPath();
    ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    /* 落地扬尘 */
    for (let i = 0; i < l.dust.length; i++) {
      const d = l.dust[i];
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(220, 232, 250, ${clamp(d.life, 0, 1) * 0.55})`;
      ctx.fill();
    }

    /* 结算：误差标尺 */
    if (l.revealed) {
      const tipX = sx + len;
      const tx = sx + state.targetDist;
      const x1 = Math.min(tipX, tx);
      const x2 = Math.max(tipX, tx);
      const by = sy + 26;
      const bc = l.err <= 10 ? 'rgba(53, 227, 155, 0.95)'
        : l.err <= 60 ? 'rgba(255, 212, 94, 0.95)'
          : 'rgba(255, 107, 107, 0.95)';

      // 两端刻度线（从落点/目标点引到标尺）
      ctx.strokeStyle = bc;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tipX, sy + 11);
      ctx.lineTo(tipX, by + 5);
      ctx.moveTo(tx, sy + 11);
      ctx.lineTo(tx, by + 5);
      ctx.stroke();

      // 标尺横线
      if (x2 - x1 > 1) {
        ctx.beginPath();
        ctx.moveTo(x1, by);
        ctx.lineTo(x2, by);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(tx, by, 3, 0, Math.PI * 2);
        ctx.fillStyle = bc;
        ctx.fill();
      }

      // 误差文字
      ctx.font = '700 13px "Segoe UI", Roboto, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = bc;
      const label = l.err === 0 ? '🎯 精准命中！' : `误差 ${l.err}px`;
      let lx = (x1 + x2) / 2;
      lx = clamp(lx, 78, W - 78);
      ctx.fillText(label, lx, by + 19);
    }
  }

  /* ---------------- 拉伸 / 放倒 ---------------- */
  function setHold(p, onFlag) {
    const l = ladders[p];
    if (!l) return;
    if (onFlag) {
      if (!state.roundActive || l.dropped || l.animating || l.holding) return;
      l.holding = true;
      l.loop.start();
      sfx.press();
    } else if (l.holding) {
      l.holding = false;
      sfx.tap();
    }
  }

  function releaseHold(p) {
    const l = ladders[p];
    if (!l) return;
    if (l.holding) {
      l.holding = false;
      sfx.tap();
    }
    if (state.roundActive && !l.dropped && !l.animating) startDrop(l);
  }

  function startDrop(l) {
    if (!state.roundActive || l.dropped || l.animating) return;
    if (l.len <= 0.5) {                       // 没拉就松手：直接判定
      l.len = 0;
      l.angle = 0;
      l.dropped = true;
      l.loop.start();
      afterDrop(l.p);
      return;
    }
    l.animating = true;
    l.t = 0;
    l.loop.start();
    buzz(8);
  }

  function afterDrop(p) {
    if (!state.roundActive) return;
    const l = ladders[p];
    if (!l || !l.dropped) return;
    if (state.mode === 'solo') {
      setTimeout(confirmLadder, 420);
    } else if (ladders[1] && ladders[1].dropped && ladders[2] && ladders[2].dropped) {
      setTimeout(confirmLadder, 460);
    } else {
      const other = p === 1 ? 2 : 1;
      tip(`🪜 玩家${p} 已放倒，等待玩家${other}…`);
    }
  }

  function stopAllLoops() {
    [1, 2].forEach(p => {
      const l = ladders[p];
      if (!l) return;
      l.holding = false;
      if (l.loop) l.loop.stop();
    });
  }

  /* ---------------- 键盘长按 ---------------- */
  function keyToPlayer(e) {
    if (state.mode === 'solo') return e.code === 'Space' ? 1 : 0;
    if (e.code === 'KeyF') return 1;
    if (e.code === 'KeyJ') return 2;
    return 0;
  }
  on(document, 'keydown', e => {
    if (e.repeat || !state.roundActive) return;
    const p = keyToPlayer(e);
    if (!p) return;
    e.preventDefault();
    setHold(p, true);
  });
  on(document, 'keyup', e => {
    const p = keyToPlayer(e);
    if (p) releaseHold(p);
  });
  on(window, 'blur', () => {
    if (!state.roundActive) return;
    [1, 2].forEach(p => {
      const l = ladders[p];
      if (l && l.holding) releaseHold(p);
    });
  });

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetDist = nextTarget();
    state.roundActive = true;

    [1, 2].forEach(p => {
      const l = ladders[p];
      if (l) resetLadder(l);
    });

    show('ladderArea');
    hide('btnStart', 'btnConfirm', 'btnNext');
    clearResult();
    [1, 2].forEach(p => {
      const l = ladders[p];
      if (l) l.loop.start();
    });

    if (state.mode === 'solo') {
      tip('🪜 目标已生成！长按画布向上拉伸梯子，松手自动放倒');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('🪜 目标已生成！两人分别拉伸各自梯子，都放倒后自动结算');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
    sfx.press();
  }

  function confirmLadder() {
    if (!state.roundActive) return;
    state.roundActive = false;
    stopAllLoops();
    buzz();
    sfx.lock();

    const l1 = ladders[1], l2 = ladders[2];
    if (!l1) return;
    const v1 = Math.round(clamp(l1.len, 0, MAX_LEN));
    const d1 = Math.abs(v1 - state.targetDist);
    l1.err = d1;
    l1.revealed = true;
    drawLadder(l1);
    if (l2) {
      const v2 = Math.round(clamp(l2.len, 0, MAX_LEN));
      const d2 = Math.abs(v2 - state.targetDist);
      l2.err = d2;
      l2.revealed = true;
      drawLadder(l2);
    }

    if (state.mode === 'solo') {
      handleSoloResult(v1, d1);
    } else {
      const v2 = Math.round(clamp(l2.len, 0, MAX_LEN));
      handleBattleResult(v1, v2, d1, Math.abs(v2 - state.targetDist));
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showFinal(); return; }
    startRound();
  }

  function handleSoloResult(len, diff) {
    const g = grade(GRADE, diff);
    tracker.push(diff, diff <= 10);
    soloFeedback(`${len}px <span class="text-gray">/ 目标 ${state.targetDist}px</span>`, diff + 'px', g, tracker.summary());
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
    sfx.grade(g.label);
  }

  function handleBattleResult(v1, v2, d1, d2) {
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    battleRound({
      title: `⚔️ 本回合结果 · 目标 ${state.targetDist}px`,
      p1: { text: `${v1}px<span class="text-gray">（误差 ${d1}px）</span>`, color: diffClass(d1) },
      p2: { text: `${v2}px<span class="text-gray">（误差 ${d2}px）</span>`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: '📏 每张画布下方已标出落点与目标的真实差距',
    });

    hide('btnConfirm');
    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点击「下一回合」继续比赛！');
    if (winner) sfx.win(); else sfx.tap();
  }

  function diffClass(d) { return d <= 15 ? 'text-green' : d <= 60 ? 'text-yellow' : 'text-red'; }

  function showFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToLadderMenu()', state.log);
    hide('btnNext');
    show('btnStart');
  }

  /* ---------------- 对外暴露 ---------------- */
  window.startLadderSolo = startSolo;
  window.backToLadderMenu = backToLadderMenu;
  window.startLadderRound = startRound;
  window.confirmLadder = confirmLadder;
  window.nextLadderRound = nextRound;
  window.closeModal = closeModal;
  window.closeLadderModal = closeModal;
  window.showLadderBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
